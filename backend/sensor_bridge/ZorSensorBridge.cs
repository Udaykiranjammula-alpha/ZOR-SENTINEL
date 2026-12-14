using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Principal;
using System.Text;
using LibreHardwareMonitor.Hardware;

namespace ZorSensorBridge
{
    internal sealed class UpdateVisitor : IVisitor
    {
        public void VisitComputer(IComputer computer)
        {
            computer.Traverse(this);
        }

        public void VisitHardware(IHardware hardware)
        {
            try
            {
                hardware.Update();
                foreach (IHardware subHardware in hardware.SubHardware)
                {
                    try
                    {
                        subHardware.Update();
                    }
                    catch
                    {
                        // Ignore isolated sub-hardware read failure (e.g., unsupported EC sensor)
                    }
                }
            }
            catch
            {
                // Ignore isolated hardware read failure
            }
        }

        public void VisitSensor(ISensor sensor) { }
        public void VisitParameter(IParameter parameter) { }
    }

    internal static class Program
    {
        private static bool IsElevated()
        {
            try
            {
                using (WindowsIdentity id = WindowsIdentity.GetCurrent())
                {
                    WindowsPrincipal principal = new WindowsPrincipal(id);
                    return principal.IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            catch
            {
                return false;
            }
        }

        private static string EscapeJson(string s)
        {
            if (s == null) return "null";
            StringBuilder sb = new StringBuilder(s.Length + 8);
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\b': sb.Append("\\b"); break;
                    case '\f': sb.Append("\\f"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ')
                            sb.AppendFormat(CultureInfo.InvariantCulture, "\\u{0:x4}", (int)c);
                        else
                            sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }

        private static string FormatFloat(float? val)
        {
            if (!val.HasValue || float.IsNaN(val.Value) || float.IsInfinity(val.Value))
                return "null";
            return val.Value.ToString("0.###", CultureInfo.InvariantCulture);
        }

        private static void CollectHardwareSensors(IHardware hw, List<string> entries)
        {
            string hwName = hw.Name ?? "Unknown";
            string hwType = hw.HardwareType.ToString();
            string hwId = hw.Identifier != null ? hw.Identifier.ToString() : "";

            foreach (ISensor sensor in hw.Sensors)
            {
                string sId = sensor.Identifier != null ? sensor.Identifier.ToString() : "";
                string sName = sensor.Name ?? "Sensor";
                string sType = sensor.SensorType.ToString();
                string val = FormatFloat(sensor.Value);
                string minVal = FormatFloat(sensor.Min);
                string maxVal = FormatFloat(sensor.Max);

                entries.Add(string.Format(
                    CultureInfo.InvariantCulture,
                    "{{\"id\":{0},\"name\":{1},\"hardware\":{2},\"hardware_id\":{3},\"hardware_type\":{4},\"sensor_type\":{5},\"value\":{6},\"min\":{7},\"max\":{8}}}",
                    EscapeJson(sId),
                    EscapeJson(sName),
                    EscapeJson(hwName),
                    EscapeJson(hwId),
                    EscapeJson(hwType),
                    EscapeJson(sType),
                    val,
                    minVal,
                    maxVal
                ));
            }

            foreach (IHardware sub in hw.SubHardware)
            {
                CollectHardwareSensors(sub, entries);
            }
        }

        private static string PollSnapshotJson(Computer computer, UpdateVisitor visitor, bool elevated)
        {
            computer.Accept(visitor);
            List<string> sensorEntries = new List<string>();
            foreach (IHardware hw in computer.Hardware)
            {
                CollectHardwareSensors(hw, sensorEntries);
            }

            return string.Format(
                CultureInfo.InvariantCulture,
                "{{\"ok\":true,\"elevated\":{0},\"timestamp_utc\":{1},\"sensor_count\":{2},\"sensors\":[{3}],\"error\":null}}",
                elevated ? "true" : "false",
                EscapeJson(DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture)),
                sensorEntries.Count,
                string.Join(",", sensorEntries)
            );
        }

        private static int Main(string[] args)
        {
            bool daemon = false;
            bool skipGpu = false;
            foreach (string arg in args)
            {
                if (string.Equals(arg, "--daemon", StringComparison.OrdinalIgnoreCase))
                    daemon = true;
                if (string.Equals(arg, "--skip-gpu", StringComparison.OrdinalIgnoreCase))
                    skipGpu = true;
            }

            bool elevated = IsElevated();
            Computer computer = null;
            try
            {
                computer = new Computer
                {
                    IsCpuEnabled = true,
                    IsGpuEnabled = !skipGpu,
                    IsMemoryEnabled = true,
                    IsMotherboardEnabled = true,
                    IsControllerEnabled = true,
                    IsStorageEnabled = true,
                    IsNetworkEnabled = false,
                    IsBatteryEnabled = false,
                    IsPsuEnabled = false
                };
                computer.Open();
                UpdateVisitor visitor = new UpdateVisitor();

                if (!daemon)
                {
                    Console.WriteLine(PollSnapshotJson(computer, visitor, elevated));
                    return 0;
                }

                // Daemon mode: read commands on stdin, emit one JSON object per line
                Console.WriteLine("{\"ready\":true,\"elevated\":" + (elevated ? "true" : "false") + "}");
                Console.Out.Flush();

                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    string cmd = line.Trim().ToLowerInvariant();
                    if (cmd == "quit" || cmd == "exit")
                        break;
                    if (cmd == "poll" || cmd == "")
                    {
                        try
                        {
                            Console.WriteLine(PollSnapshotJson(computer, visitor, elevated));
                        }
                        catch (Exception pollEx)
                        {
                            Console.WriteLine(string.Format(
                                CultureInfo.InvariantCulture,
                                "{{\"ok\":false,\"elevated\":{0},\"sensors\":[],\"error\":{1}}}",
                                elevated ? "true" : "false",
                                EscapeJson(pollEx.Message)
                            ));
                        }
                        Console.Out.Flush();
                    }
                }
                return 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine(string.Format(
                    CultureInfo.InvariantCulture,
                    "{{\"ok\":false,\"elevated\":{0},\"sensors\":[],\"error\":{1}}}",
                    elevated ? "true" : "false",
                    EscapeJson(ex.Message)
                ));
                return 1;
            }
            finally
            {
                if (computer != null)
                {
                    try { computer.Close(); } catch { }
                }
            }
        }
    }
}

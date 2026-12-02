namespace OtzarWindowsOcr;

internal static class Cfg
{
    public static readonly string Dir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "OtzarSeforim");
}

internal static class Mem
{
    public static void Schedule(int milliseconds) { }
}

internal sealed class BridgeException : Exception
{
    private BridgeException(string message) : base(message) { }
    public BridgeException(string code, string message, int status) : base(message) { }
    public static BridgeException Unsupported(string message) => new(message);
    public static BridgeException BadRequest(string message) => new(message);
}


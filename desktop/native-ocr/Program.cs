using System.Text.Json;
using OtzarWindowsOcr;

if (args.Length != 1)
{
    Console.Error.WriteLine("Usage: OtzarWindowsOcr.exe --server | --check");
    return 2;
}

if (args[0] == "--check")
{
    Console.WriteLine(JsonSerializer.Serialize(OneOcrApi.Status()));
    return 0;
}

if (args[0] != "--server") return 2;

// Keep the OCR engine alive between pages so the native model is not reloaded for every scan.
string? line;
while ((line = Console.ReadLine()) is not null)
{
    try
    {
        using var document = JsonDocument.Parse(line);
        var result = await OneOcrApi.Recognize(document.RootElement);
        Console.WriteLine(JsonSerializer.Serialize(result));
    }
    catch (Exception ex)
    {
        Console.WriteLine(JsonSerializer.Serialize(new { error = ex.Message }));
    }
    Console.Out.Flush();
}
return 0;

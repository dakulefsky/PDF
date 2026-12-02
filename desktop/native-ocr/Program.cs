using System.Text.Json;
using OtzarWindowsOcr;

if (args.Length != 1)
{
    Console.Error.WriteLine("Usage: OtzarWindowsOcr.exe <png-image-path> | --check");
    return 2;
}

if (args[0] == "--check")
{
    Console.WriteLine(JsonSerializer.Serialize(OneOcrApi.Status()));
    return 0;
}

try
{
    using var document = JsonDocument.Parse(JsonSerializer.Serialize(new
    {
        image = Convert.ToBase64String(await File.ReadAllBytesAsync(args[0]))
    }));
    var result = await OneOcrApi.Recognize(document.RootElement);
    Console.WriteLine(JsonSerializer.Serialize(result));
    return 0;
}
catch (Exception ex)
{
    Console.Error.WriteLine(ex.Message);
    return 1;
}

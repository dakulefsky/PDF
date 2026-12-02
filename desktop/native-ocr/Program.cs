using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

if (args.Length != 1 || !File.Exists(args[0]))
{
    Console.Error.WriteLine("Expected a PNG image path.");
    return 2;
}

try
{
    var engine = OcrEngine.TryCreateFromUserProfileLanguages();
    if (engine is null)
    {
        Console.Error.WriteLine("Windows Hebrew OCR is unavailable. Install the Hebrew OCR language pack in Windows Settings > Time & language > Language & region > Hebrew > Language options.");
        return 3;
    }

    using var stream = new InMemoryRandomAccessStream();
    using (var writer = new DataWriter(stream))
    {
        writer.WriteBytes(await File.ReadAllBytesAsync(args[0]));
        await writer.StoreAsync();
        await writer.FlushAsync();
        writer.DetachStream();
    }
    stream.Seek(0);

    var decoder = await BitmapDecoder.CreateAsync(stream);
    using var bitmap = await decoder.GetSoftwareBitmapAsync(
        BitmapPixelFormat.Bgra8,
        BitmapAlphaMode.Premultiplied);
    var result = await engine.RecognizeAsync(bitmap);
    foreach (var line in result.Lines)
        Console.WriteLine(line.Text);
    return 0;
}
catch (Exception ex)
{
    Console.Error.WriteLine(ex.Message);
    return 1;
}

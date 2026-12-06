# Local generation on Apple Silicon

Shotgraph uses the same generation jobs, media validation, and version records for local and hosted providers. Open **Settings → AI Providers → Local media** to check Bonsai, Klein, or Kokoro. Start the runtime, refresh its status, then open the corresponding generation picker.

## Text

With Ollama running, install the default text model.

```sh
ollama pull qwen3:4b
```

Select Ollama in the text action or set Ollama as the Text workspace default. **AI Providers → Ollama** lets you choose a different installed tag. An explicit model on a generation action takes precedence.

## Image

- **Bonsai Image 4B** uses the binary MLX backend from the [PrismML demo](https://github.com/PrismML-Eng/Bonsai-Image-Demo). In the demo directory, run `BONSAI_VARIANT=binary ./setup.sh`, then `BONSAI_VARIANT=binary FRONTEND_PORT=3100 ./scripts/serve.sh`. Shotgraph checks `http://127.0.0.1:8000` by default. Set `STUDIO_BONSAI_URL` on the Shotgraph server if you choose another backend port.
- **FLUX.2 Klein 4B** uses [mflux](https://github.com/mflux-community/mflux) on Apple Silicon. Install mflux separately and make `mflux-generate-flux2` available on the Shotgraph server's PATH, or set `STUDIO_MFLUX_BIN` to the executable's absolute path. Shotgraph requests the distilled 4-bit model. The first generation may download weights.

Both appear in the Asset and Storyboard image pickers and generate one text-to-image preview at a time. Shotgraph queues local image jobs across both models. Bonsai's separate server can keep weights resident, so on a 16 GB Mac close it when switching to Klein if memory pressure rises. For image refinement with reference frames, select a reference-capable provider.

## Voice and Foley

Run the [Kokoro-FastAPI CPU runtime](https://github.com/remsky/Kokoro-FastAPI) as a separate local service. Its default address is `http://127.0.0.1:8880`. Set `STUDIO_KOKORO_URL` on the Shotgraph server to use another loopback port. Choose **Kokoro · Local** in the character voice editor and choose a voice. Auditions and cast lines use the existing voice pipeline.

For Foley, open a Sound item with the SFX role and choose **Generate Foley**. The procedural generator runs through the existing local audio pipeline.

## Music

Open a Sound item with the Music role and choose **Music library**. Add a downloaded audio file and record its source, license, and any required attribution. The library is shared across projects. **Use in project** makes a project-owned audio take and copies its credit metadata. Download tracks separately from sources such as the [YouTube Audio Library](https://support.google.com/youtube/answer/3376882) and follow the terms for each track.

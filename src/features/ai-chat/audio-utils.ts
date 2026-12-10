export async function convertToWav(source: Blob, filename = 'recording.wav'): Promise<File> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await source.arrayBuffer());
    const targetRate = 16000;
    const ratio = decoded.sampleRate / targetRate;
    const outputLength = Math.ceil(decoded.length / ratio);
    const samples = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      const sourceIndex = Math.min(decoded.length - 1, Math.floor(i * ratio));
      let mono = 0;
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) mono += decoded.getChannelData(channel)[sourceIndex] / decoded.numberOfChannels;
      samples[i] = mono;
    }
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeText = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
    writeText(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); writeText(8, 'WAVE');
    writeText(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, targetRate, true); view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); writeText(36, 'data'); view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) { const value = Math.max(-1, Math.min(1, samples[i])); view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true); }
    return new File([buffer], filename, { type: 'audio/wav' });
  } finally { await context.close(); }
}

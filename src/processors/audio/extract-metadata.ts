/**
 * Audio Metadata Extraction using FFmpeg Container
 */

export interface AudioMetadata {
  duration: number;
  codec?: string;
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
}

/**
 * Get audio metadata using FFmpeg container
 */
export async function getAudioMetadata(
  container: DurableObjectStub,
  audioUrl: string
): Promise<AudioMetadata> {
  const response = await container.fetch('http://container/probe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: audioUrl }),
  });

  if (!response.ok) {
    const error = await response.json() as { error?: string };
    throw new Error(error.error || 'Failed to probe audio');
  }

  const metadata = await response.json() as {
    format?: { duration?: string; bit_rate?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      sample_rate?: string;
      channels?: number;
    }>;
  };

  const audioStream = metadata.streams?.find(s => s.codec_type === 'audio');

  return {
    duration: parseFloat(metadata.format?.duration || '0'),
    codec: audioStream?.codec_name,
    bitrate: parseInt(metadata.format?.bit_rate || '0'),
    sampleRate: parseInt(audioStream?.sample_rate || '0'),
    channels: audioStream?.channels,
  };
}

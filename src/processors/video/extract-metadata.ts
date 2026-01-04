/**
 * Video Metadata Extraction using FFmpeg Container
 */

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  codec?: string;
  bitrate?: number;
  hasAudio: boolean;
  audioCodec?: string;
  audioBitrate?: number;
  audioSampleRate?: number;
  audioChannels?: number;
}

/**
 * Get video metadata using FFmpeg container
 */
export async function getVideoMetadata(
  container: DurableObjectStub,
  videoUrl: string
): Promise<VideoMetadata> {
  const response = await container.fetch('http://container/probe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: videoUrl }),
  });

  if (!response.ok) {
    const error = await response.json() as { error?: string };
    throw new Error(error.error || 'Failed to probe video');
  }

  const metadata = await response.json() as {
    format?: { duration?: string; bit_rate?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      bit_rate?: string;
      sample_rate?: string;
      channels?: number;
    }>;
  };

  const videoStream = metadata.streams?.find(s => s.codec_type === 'video');
  const audioStream = metadata.streams?.find(s => s.codec_type === 'audio');

  return {
    duration: parseFloat(metadata.format?.duration || '0'),
    width: videoStream?.width || 0,
    height: videoStream?.height || 0,
    codec: videoStream?.codec_name,
    bitrate: parseInt(metadata.format?.bit_rate || '0'),
    hasAudio: !!audioStream,
    audioCodec: audioStream?.codec_name,
    audioBitrate: audioStream?.bit_rate ? parseInt(audioStream.bit_rate) : undefined,
    audioSampleRate: audioStream?.sample_rate ? parseInt(audioStream.sample_rate) : undefined,
    audioChannels: audioStream?.channels,
  };
}

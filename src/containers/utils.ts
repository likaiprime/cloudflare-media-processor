/**
 * Container Utility Functions
 */

/**
 * Get a random container instance for load balancing
 */
export async function getRandomContainer(
  namespace: DurableObjectNamespace,
  maxInstances: number = 5
): Promise<DurableObjectStub> {
  const instanceId = Math.floor(Math.random() * maxInstances);
  const id = namespace.idFromName(`ffmpeg-${instanceId}`);
  return namespace.get(id);
}

/**
 * Get a specific container instance by ID
 */
export async function getContainerById(
  namespace: DurableObjectNamespace,
  instanceId: number
): Promise<DurableObjectStub> {
  const id = namespace.idFromName(`ffmpeg-${instanceId}`);
  return namespace.get(id);
}

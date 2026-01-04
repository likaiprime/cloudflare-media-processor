/**
 * Type declarations for Cloudflare Containers
 * @see https://developers.cloudflare.com/containers/
 */

declare module 'cloudflare:container' {
  /**
   * Base class for Cloudflare Container Durable Objects
   */
  export abstract class Container {
    /**
     * The default port the container listens on
     */
    defaultPort?: number;

    /**
     * Time after which the container should sleep if inactive
     * Format: "30s", "5m", "1h"
     */
    sleepAfter?: string;

    /**
     * Maximum memory in MB for the container
     */
    maxMemoryMb?: number;

    /**
     * Called when the container starts
     */
    onStart?(): void;

    /**
     * Called when the container stops
     */
    onStop?(): void;

    /**
     * Called when an error occurs
     */
    onError?(error: unknown): void;

    /**
     * Make a fetch request to the container
     */
    fetch(request: Request | string, init?: RequestInit): Promise<Response>;
  }
}

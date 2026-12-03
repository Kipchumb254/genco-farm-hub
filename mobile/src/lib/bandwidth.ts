export function logBytes(path: string, status: number, bytes: number) {
  if (__DEV__)
    console.debug(`[API] ${path.split("?")[0]} ${status} ${bytes} bytes`);
}

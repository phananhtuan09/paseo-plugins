const LOCAL = /^\.\.?\//;

/** Resolves a bundler-style local import to its TypeScript file when Node finds no extension. */
export async function resolve(specifier, context, next) {
  if (LOCAL.test(specifier) && !/\.[a-z]+$/i.test(specifier)) {
    for (const suffix of [".ts", ".tsx"]) {
      try {
        return await next(specifier + suffix, context);
      } catch {
        // Try the next extension.
      }
    }
  }
  return next(specifier, context);
}

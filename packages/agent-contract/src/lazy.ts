const ARK_KIND = ' arkKind'

type Method = (...args: unknown[]) => unknown

function lazy<T extends object>(build: () => T): T {
  let built: T | undefined
  const methods = new Map<PropertyKey, { method: Method; bound: Method }>()
  const real = (): T => (built ??= build())

  return new Proxy((() => {}) as unknown as T, {
    apply: (_target, thisArg, args) => Reflect.apply(real() as Method, thisArg, args),
    get: (_target, key) => {
      const value: unknown = Reflect.get(real(), key)
      if (typeof value !== 'function' || ARK_KIND in value) {
        return value
      }
      const cached = methods.get(key)
      if (cached?.method === value) {
        return cached.bound
      }
      const bound = (value as Method).bind(real())
      methods.set(key, { method: value as Method, bound })
      return bound
    },
    set: (_target, key, value) => Reflect.set(real(), key, value),
    has: (_target, key) => Reflect.has(real(), key),
    ownKeys: () => Reflect.ownKeys(real()),
    getOwnPropertyDescriptor: (_target, key) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(real(), key)
      return descriptor === undefined ? undefined : { ...descriptor, configurable: true }
    },
    defineProperty: (_target, key, descriptor) => Reflect.defineProperty(real(), key, descriptor),
    deleteProperty: (_target, key) => Reflect.deleteProperty(real(), key),
    getPrototypeOf: () => Reflect.getPrototypeOf(real()),
  })
}

export { lazy }

declare const _default:
  | import('vite').UserConfig
  | Promise<import('vite').UserConfig>
  | ((env: import('vite').ConfigEnv) => import('vite').UserConfig)
  | ((env: import('vite').ConfigEnv) => Promise<import('vite').UserConfig>)
  | ((
      env: import('vite').ConfigEnv,
    ) => import('vite').UserConfig | Promise<import('vite').UserConfig>)
export default _default

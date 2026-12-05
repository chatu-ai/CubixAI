interface ImportMetaEnv {
  /** 官网地址，资料中心和后台里「返回官网」等链接用，默认 https://www.cubixai.com */
  readonly VITE_MAIN_SITE_URL?: string
  /** 资料中心网址（官网导航「资料中心」指向这里）；不配置时官网不显示这一项 */
  readonly VITE_RESOURCES_URL?: string
}

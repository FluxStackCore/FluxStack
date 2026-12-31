/// <reference types="vite/client" />

/** `import capa from './capa.jpg?image'`, para o <Image>. */
declare module '*?image' {
  const image: import('./framework/Image').ImageFile
  export default image
}

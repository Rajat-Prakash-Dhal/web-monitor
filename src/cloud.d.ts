declare module '*.mjs' {
  export function demo(
    s: string,
    previous?: any,
    open?: any
  ): { result: any; transition: any };
}

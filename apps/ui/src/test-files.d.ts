/** Files read as text by the tests: Vite does it, TypeScript does not know. */
declare module "*?raw" {
  const text: string;
  export default text;
}
interface ImportMeta {
  glob(
    pattern: string[],
    options: { query: "?raw"; import: "default"; eager: true },
  ): Record<string, string>;
}

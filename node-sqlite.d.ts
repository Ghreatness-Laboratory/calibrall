declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string, options?: Record<string, any>);
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: any[]): any;
      get(...params: any[]): any;
      all(...params: any[]): any[];
    };
    close(): void;
  }
}

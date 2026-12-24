/* eslint-disable no-var, @typescript-eslint/no-explicit-any -- ambient declarations for the node test runner */
declare var require: {
  (id: string): any;
};

declare var __DEV__: boolean;

declare module 'expo' {
  export function isRunningInExpoGo(): boolean;
  export function requireOptionalNativeModule<T = unknown>(moduleName: string): T | null;
}

declare module 'node:test' {
  const test: {
    (name: string, fn: () => void | Promise<void>): void;
  };
  export default test;
}

declare module 'node:assert/strict' {
  const assert: {
    equal: (actual: unknown, expected: unknown, message?: string) => void;
    notEqual: (actual: unknown, expected: unknown, message?: string) => void;
    deepEqual: (actual: unknown, expected: unknown, message?: string) => void;
    ok: (value: unknown, message?: string) => asserts value;
    match: (value: string, regexp: RegExp, message?: string) => void;
    throws: (fn: () => unknown, message?: string) => void;
  };
  export default assert;
}

declare class Buffer extends Uint8Array {
  static from(value: string, encoding?: string): Buffer;
  toString(encoding?: string): string;
}

declare module 'node:crypto' {
  const crypto: {
    pbkdf2Sync: (
      password: string,
      salt: Uint8Array,
      iterations: number,
      keylen: number,
      digest: string
    ) => Buffer;
    createHmac: (
      alg: string,
      key: string | Uint8Array
    ) => {
      update: (data: string | Uint8Array) => { digest: (enc: 'hex') => string };
    };
  };
  export default crypto;
}

declare var __dirname: string;

declare module 'node:fs' {
  const fs: {
    readFileSync(path: string, encoding: 'utf8'): string;
    readdirSync(path: string): string[];
    statSync(path: string): { size: number };
  };
  export default fs;
}

declare module 'node:path' {
  const path: { join(...parts: string[]): string };
  export default path;
}

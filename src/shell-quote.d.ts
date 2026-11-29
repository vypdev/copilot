declare module "shell-quote" {
    export function parse(s: string, env?: Record<string, string> | ((name: string) => string),
        options?: { splitUnquoted?: boolean | string }): unknown[];
    export function quote(args: string[]): string;
}

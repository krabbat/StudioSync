export type Config={name:string;host:string;port:number;username:string;fingerprint:string;root:string;gateway:string;quota_gb:number;password_set?:boolean;gateway_secret_set?:boolean}
export function parseStorageConfig(data:unknown):Config|null

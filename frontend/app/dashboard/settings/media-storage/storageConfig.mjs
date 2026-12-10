// DRF may render an unconfigured storage as an empty HTTP response in older versions.
// Distinguish that from malformed data: never replace saved settings with a partial response.
export function parseStorageConfig(data) {
 if (data === null || data === undefined || data === '' || data?.configured === false) return null
 if (typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid storage configuration')
 const strings=['name','host','username','fingerprint','root','gateway']
 const numbers=['port','quota_gb']
 const flags=['password_set','gateway_secret_set']
 if (!strings.every(k=>typeof data[k]==='string') ||
     !numbers.every(k=>Number.isSafeInteger(data[k])&&data[k]>0) ||
     !flags.every(k=>typeof data[k]==='boolean')) throw new TypeError('Incomplete storage configuration')
 return Object.fromEntries([...strings,...numbers,...flags].map(k=>[k,data[k]]))
}

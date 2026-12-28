// Public asset allowlist. Add new public paths deliberately; never copy .env, DB migrations, source tests or server functions.
import {mkdir,copyFile,lstat,rm} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
const publicFiles=[
  "account.js",
  "admin-delete.js",
  "admin-login.css",
  "admin-noir.css",
  "admin-noir.js",
  "admin-push.js",
  "app.js",
  "admin-mfa.js",
  "admin-mfa.css",
  "assets/fonts/Cormorant-OFL.txt",
  "assets/fonts/cormorant-noir.woff",
  "auth-cinematic.css",
  "auth-cinematic.js",
  "auth-portal-3d.css",
  "booking-date.css",
  "booking-date.js",
  "client-login.css",
  "glass.css",
  "i18n.js",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "icon.svg",
  "index.html",
  "install.js",
  "language.css",
  "logo-refresh.css",
  "manifest.webmanifest",
  "password-recovery.js",
  "pdf-export.js",
  "politica-confidentialitate.html",
  "premium-motion.css",
  "styles.css",
  "sw.js",
  "tt-beauty-logo.webp",
  "wow-suite.css",
  "wow-suite.js",
  "_headers",
  "404.html",
  "_redirects"
];
const out=resolve('dist');
await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
for(const file of publicFiles){
  if(file.startsWith('/')||file.split('/').some(x=>x==='..'||x.startsWith('.')))throw new Error('Invalid public file');
  const info=await lstat(file);
  if(!info.isFile()||info.isSymbolicLink())throw new Error('Unexpected public file type: '+file);
  const dest=resolve(out,file);await mkdir(dirname(dest),{recursive:true});await copyFile(file,dest);
}
console.log('Public assets copied:',publicFiles.length);


// Zero-dependency static server for local development: `node dev-server.js` → http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const port = +process.env.PORT || 3000;
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let file = path.normalize(path.join(root, url === '/' ? 'index.html' : url));
  if (!file.startsWith(root) || /[\\/]\.|~/.test(file.slice(root.length))) { res.writeHead(403); return res.end(); } // never serve .git and other dot-folders
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, () => console.log(`InstantMap running at http://localhost:${port}`));

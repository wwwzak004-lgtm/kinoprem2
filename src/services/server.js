const http = require('http');
const { PORT } = require('../config/constants');

function startMiniServer(port = PORT) {
    const server = http.createServer((req, res) => {
        if (req.url === '/health') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ status: 'ok', uptime: Math.floor(process.uptime()) }));
            return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bot is running...');
    });

    server.on('error', (err) => {
        console.error('❌ Mini-server xatosi:', err.message);
    });

    server.listen(port, '0.0.0.0', () => {
        console.log(`📡 Mini-server ${port}-portda ishlamoqda`);
    });

    return server;
}

function stopMiniServer(server) {
    return new Promise((resolve) => {
        if (!server || !server.listening) {
            return resolve();
        }
        server.close(() => {
            console.log('📡 Mini-server to\'xtatildi');
            resolve();
        });
    });
}

module.exports = {
    startMiniServer,
    stopMiniServer
};

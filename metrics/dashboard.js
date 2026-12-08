const status = document.getElementById('dashboardStatus');
const notice = document.getElementById('dashboardNotice');
let socket;
let reconnectTimer;

function connect() {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${scheme}//${location.host}/metrics?protocol=json`);
    status.textContent = 'Connecting';

    socket.onopen = () => {
        const token = localStorage.getItem('pulsechat-token');
        if (!token) {
            notice.textContent =
                'Sign in to PulseChat in this browser to view metrics.';
            return;
        }

        socket.send(Codec.encode(
            Codec.frame('resume', { token: token }),
            'json'
        ));
    };

    socket.onmessage = event => {
        const message = Codec.decode(event.data, 'json');

        if (message.type === 'ready') {
            status.textContent = 'Connected';
            status.dataset.state = 'connected';
            notice.textContent = 'Receiving live server snapshots.';
        } else if (message.type === 'metrics') {
            document.getElementById('activeMessagingConnections').textContent =
                message.payload.activeMessagingConnections;
            document.getElementById('monitoringConnections').textContent =
                message.payload.monitoringConnections;
            document.getElementById('messagesPerSecond').textContent =
                message.payload.messagesPerSecond;
            document.getElementById('payloadBytesPerSecond').textContent =
                message.payload.payloadBytesPerSecond;
            document.getElementById('totalMessages').textContent =
                message.payload.totalMessages;
        } else if (message.type === 'error') {
            notice.textContent = message.payload.message;
        }
    };

    socket.onclose = () => {
        status.textContent = 'Reconnecting';
        status.dataset.state = 'disconnected';
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connect, 1000);
    };

    socket.onerror = () => socket.close();
}

connect();

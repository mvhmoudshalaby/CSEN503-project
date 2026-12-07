class Connection {
    constructor(onFrame, onStatus) {
        this.onFrame = onFrame;
        this.onStatus = onStatus;
        this.protocol = localStorage.getItem('pulsechat-protocol') || 'json';
        this.socket = null;
        this.reconnectTimer = null;

        window.addEventListener('online', () => this.restart());
        this.connect();
    }

    connect() {
        const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(
            `${scheme}//${location.host}/?protocol=${this.protocol}`
        );

        this.socket = socket;
        this.onStatus('Connecting');

        socket.onopen = () => {
            if (this.socket !== socket) {
                return;
            }

            this.onStatus('Connected');
            const token = localStorage.getItem('pulsechat-token');
            if (token) {
                this.send('resume', { token: token });
            }
        };

        socket.onmessage = event => {
            if (this.socket === socket) {
                this.onFrame(Codec.decode(event.data, this.protocol));
            }
        };

        socket.onclose = () => {
            if (this.socket !== socket) {
                return;
            }

            this.onStatus('Reconnecting');
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => this.connect(), 1000);
        };

        socket.onerror = () => socket.close();
    }

    send(type, payload, metadata) {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
            return false;
        }

        this.socket.send(Codec.encode(
            Codec.frame(type, payload, metadata),
            this.protocol
        ));
        return true;
    }

    changeProtocol(protocol) {
        this.protocol = protocol;
        localStorage.setItem('pulsechat-protocol', protocol);
        this.restart();
    }

    restart() {
        clearTimeout(this.reconnectTimer);
        const previous = this.socket;
        this.socket = null;

        if (previous) {
            previous.close();
        }

        this.connect();
    }
}

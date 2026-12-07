const element = id => document.getElementById(id);
const loginPanel = element('loginPanel');
const chat = element('chat');
const messagesElement = element('messages');
const notice = element('notice');
const protocolSelector = element('protocol');

const savedToken = localStorage.getItem('pulsechat-token');
let currentUser = savedToken
    ? localStorage.getItem('pulsechat-user') || ''
    : '';
let authenticated = false;
let users = [];
let groups = [];
let selectedConversation = '';
const messages = new Map();

function outboxKey(name) {
    return `pulsechat-outbox:${name}`;
}

function readOutbox(name) {
    const saved = localStorage.getItem(outboxKey(name));
    return saved ? JSON.parse(saved) : [];
}

function writeOutbox(name, pending) {
    localStorage.setItem(outboxKey(name), JSON.stringify(pending));
}

function messageId() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(
        bytes,
        byte => byte.toString(16).padStart(2, '0')
    ).join('');
}

function conversationKey(message) {
    if (message.groupId) {
        return `group:${message.groupId}`;
    }

    const otherUser = message.sender === currentUser
        ? message.recipient
        : message.sender;

    return `user:${otherUser}`;
}

function renderMessage(message, pending) {
    const bubble = document.createElement('div');
    bubble.className = 'message';
    if (message.sender === currentUser) {
        bubble.classList.add('own-message');
    }
    if (pending) {
        bubble.classList.add('pending-message');
    }

    const sender = document.createElement('div');
    sender.className = 'message-sender';
    sender.textContent = message.sender === currentUser
        ? 'You'
        : message.sender;

    const body = document.createElement('div');
    body.className = 'message-body';
    body.textContent = message.payload;

    const time = document.createElement('time');
    time.textContent = pending
        ? 'Waiting to send'
        : new Date(message.timestamp).toLocaleTimeString();

    bubble.append(sender, body, time);
    messagesElement.appendChild(bubble);
}

function renderMessages() {
    messagesElement.replaceChildren();

    if (!selectedConversation) {
        return;
    }

    const visibleMessages = [...messages.values()]
        .filter(message => conversationKey(message) === selectedConversation)
        .map(message => ({ message: message, pending: false }));

    if (currentUser) {
        for (const queued of readOutbox(currentUser)) {
            const queuedMessage = {
                id: queued.id,
                sender: currentUser,
                recipient: queued.recipient || '',
                groupId: queued.groupId || '',
                payload: queued.payload,
                timestamp: queued.timestamp || Date.now(),
                seq: Number.MAX_SAFE_INTEGER
            };

            if (
                conversationKey(queuedMessage) === selectedConversation &&
                !messages.has(`${currentUser}:${queued.id}`)
            ) {
                visibleMessages.push({
                    message: queuedMessage,
                    pending: true
                });
            }
        }
    }

    visibleMessages.sort((left, right) =>
        left.message.seq - right.message.seq
    );

    for (const item of visibleMessages) {
        renderMessage(item.message, item.pending);
    }

    messagesElement.scrollTop = messagesElement.scrollHeight;
}

function selectConversation(key, title, type) {
    selectedConversation = key;
    element('conversationTitle').textContent = title;
    element('conversationType').textContent = type;
    renderContacts();
    renderMessages();
}

function renderContacts() {
    const contacts = element('contacts');
    contacts.replaceChildren();

    const conversations = [
        ...users
            .filter(name => name !== currentUser)
            .map(name => ({
                key: `user:${name}`,
                title: name,
                type: 'Direct message'
            })),
        ...groups.map(group => ({
            key: `group:${group.id}`,
            title: `# ${group.name}`,
            type: 'Group'
        }))
    ];

    if (!selectedConversation && conversations.length) {
        selectedConversation = conversations[0].key;
        element('conversationTitle').textContent = conversations[0].title;
        element('conversationType').textContent = conversations[0].type;
    }

    for (const conversation of conversations) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'contact';
        if (conversation.key === selectedConversation) {
            button.classList.add('selected');
        }
        button.textContent = conversation.title;
        button.addEventListener('click', () => {
            selectConversation(
                conversation.key,
                conversation.title,
                conversation.type
            );
        });
        contacts.appendChild(button);
    }

    renderMessages();
}

function renderGroupMembers() {
    const container = element('groupMembers');
    container.replaceChildren();

    for (const name of users.filter(item => item !== currentUser)) {
        const label = document.createElement('label');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = name;
        label.append(checkbox, document.createTextNode(name));
        container.appendChild(label);
    }
}

function showChat() {
    loginPanel.hidden = true;
    chat.hidden = false;
    element('identity').textContent = currentUser
        ? `Signed in as ${currentUser}`
        : 'Reconnecting account...';
}

function sendPendingMessages() {
    for (const queued of readOutbox(currentUser)) {
        connection.send('send', queued.payload, {
            id: queued.id,
            recipient: queued.recipient || '',
            groupId: queued.groupId || ''
        });
    }
    renderMessages();
}

function handleFrame(message) {
    switch (message.type) {
        case 'connections':
            element('connectionCount').textContent =
                message.payload.count;
            break;
        case 'ready':
            if (currentUser && currentUser !== message.payload.name) {
                messages.clear();
                selectedConversation = '';
            }
            currentUser = message.payload.name;
            authenticated = true;
            localStorage.setItem('pulsechat-user', currentUser);
            localStorage.setItem('pulsechat-token', message.payload.token);
            showChat();
            sendPendingMessages();
            break;
        case 'history':
            for (const savedMessage of message.payload) {
                messages.set(
                    `${savedMessage.sender}:${savedMessage.id}`,
                    savedMessage
                );
            }
            renderMessages();
            break;
        case 'message':
            messages.set(`${message.sender}:${message.id}`, message);
            renderMessages();
            break;
        case 'ack': {
            const queued = readOutbox(currentUser);
            writeOutbox(
                currentUser,
                queued.filter(item => item.id !== message.id)
            );
            notice.textContent = 'Message saved';
            renderMessages();
            break;
        }
        case 'directory':
            users = message.payload.users;
            groups = message.payload.groups;
            localStorage.setItem(
                `pulsechat-directory:${currentUser}`,
                JSON.stringify({ users: users, groups: groups })
            );
            renderGroupMembers();
            renderContacts();
            break;
        case 'group_created':
            notice.textContent = 'Group created';
            break;
        case 'error':
            notice.textContent = message.payload.message;
            if (message.payload.message === 'Invalid session') {
                localStorage.removeItem('pulsechat-token');
                localStorage.removeItem('pulsechat-user');
                currentUser = '';
                authenticated = false;
                chat.hidden = true;
                loginPanel.hidden = false;
            }
            break;
        default:
            break;
    }
}

function updateConnectionStatus(status) {
    element('connectionStatus').textContent = status;
    element('connectionStatus').dataset.state =
        status === 'Connected' ? 'connected' : 'disconnected';

    if (status !== 'Connected') {
        authenticated = false;
    }

    if (currentUser) {
        showChat();
    }
}

const connection = new Connection(handleFrame, updateConnectionStatus);
protocolSelector.value = connection.protocol;

if (currentUser) {
    const cachedDirectory = localStorage.getItem(
        `pulsechat-directory:${currentUser}`
    );
    if (cachedDirectory) {
        const directory = JSON.parse(cachedDirectory);
        users = directory.users;
        groups = directory.groups;
    }
    showChat();
    renderGroupMembers();
    renderContacts();
}

function authenticate(type) {
    const sent = connection.send(type, {
        name: element('username').value,
        password: element('password').value
    });

    if (!sent) {
        notice.textContent = 'Waiting for the server connection';
    }
}

element('loginButton').addEventListener('click', () => authenticate('login'));
element('registerButton').addEventListener(
    'click',
    () => authenticate('register')
);

element('logoutButton').addEventListener('click', () => {
    localStorage.removeItem('pulsechat-token');
    localStorage.removeItem('pulsechat-user');
    location.reload();
});

protocolSelector.addEventListener('change', () => {
    connection.changeProtocol(protocolSelector.value);
});

element('newGroupButton').addEventListener('click', () => {
    element('groupEditor').hidden = !element('groupEditor').hidden;
});

element('createGroupButton').addEventListener('click', () => {
    if (!authenticated || !element('groupName').value.trim()) {
        notice.textContent = 'Connect and enter a group name first';
        return;
    }

    const members = [
        ...element('groupMembers').querySelectorAll('input:checked')
    ].map(input => input.value);

    connection.send('group_create', {
        name: element('groupName').value,
        members: members
    });
    element('groupName').value = '';
    element('groupEditor').hidden = true;
});

element('compose').addEventListener('submit', event => {
    event.preventDefault();

    const text = element('body').value;
    if (!currentUser || !selectedConversation || !text.trim()) {
        return;
    }

    const isGroup = selectedConversation.startsWith('group:');
    const queued = {
        id: messageId(),
        recipient: isGroup ? '' : selectedConversation.slice(5),
        groupId: isGroup ? selectedConversation.slice(6) : '',
        payload: text,
        timestamp: Date.now()
    };

    const outbox = readOutbox(currentUser);
    outbox.push(queued);
    writeOutbox(currentUser, outbox);

    if (authenticated) {
        connection.send('send', queued.payload, {
            id: queued.id,
            recipient: queued.recipient,
            groupId: queued.groupId
        });
    } else {
        notice.textContent = 'Message queued until the connection returns';
    }

    element('body').value = '';
    renderMessages();
});

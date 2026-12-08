let intervalMessages = 0;
let intervalBytes = 0;
let totalMessages = 0;
let intervalStartedAt = Date.now();

function record(payloadBytes) {
    intervalMessages += 1;
    intervalBytes += payloadBytes;
    totalMessages += 1;
}

function snapshot(activeMessagingConnections, monitoringConnections) {
    const now = Date.now();
    const elapsedSeconds = Math.max(now - intervalStartedAt, 1) / 1000;
    const result = {
        activeMessagingConnections: activeMessagingConnections,
        monitoringConnections: monitoringConnections,
        messagesPerSecond: Number(
            (intervalMessages / elapsedSeconds).toFixed(2)
        ),
        payloadBytesPerSecond: Math.round(intervalBytes / elapsedSeconds),
        totalMessages: totalMessages
    };

    intervalMessages = 0;
    intervalBytes = 0;
    intervalStartedAt = now;
    return result;
}

module.exports = { record, snapshot };

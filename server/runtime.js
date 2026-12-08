function isSupportedNode(version = process.versions.node) {
    const [major, minor] = version.split('.').map(Number);
    return major > 22 || (major === 22 && minor >= 5);
}

module.exports = { isSupportedNode };

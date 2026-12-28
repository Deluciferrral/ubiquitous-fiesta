const DEFAULT_GENESIS_BITCOIN_ADDRESS = 'bc1qjw0g7c9rne0qa4zvrav952j5zv596lt0uu3239'; // from user's E:\Bitcoin\genisis\wallet.dat dump

function getGenesisBitcoinAddress() {
    return process.env.BRIDGE_BITCOIN_ADDRESS || DEFAULT_GENESIS_BITCOIN_ADDRESS;
}

module.exports = {
    DEFAULT_GENESIS_BITCOIN_ADDRESS,
    getGenesisBitcoinAddress
};
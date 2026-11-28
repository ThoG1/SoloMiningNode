"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MiningJob = void 0;
const bitcoin_address_validation_1 = require("bitcoin-address-validation");
const bitcoinjs = require("bitcoinjs-lib");
const eResponseMethod_1 = require("./enums/eResponseMethod");
const stratum_constants_1 = require("./stratum.constants");
const MAX_BLOCK_WEIGHT = 4000000;
const MAX_SCRIPT_SIZE = 100;
class MiningJob {
    constructor(configService, network, jobId, payoutInformation, jobTemplate) {
        this.network = network;
        this.jobId = jobId;
        this.creation = new Date().getTime();
        this.jobTemplateId = jobTemplate.blockData.id;
        this.merkleBranchBuffers = jobTemplate.merkle_branch.map(branch => Buffer.from(branch, 'hex'));
        this.coinbaseTransaction = this.createCoinbaseTransaction(payoutInformation, jobTemplate.blockData.coinbasevalue);
        const segwitMagicBits = Buffer.from('aa21a9ed', 'hex');
        let poolIdentifier = "SoloMiningNode";
        let extra = Buffer.from(poolIdentifier);
        const blockHeightEncoded = bitcoinjs.script.number.encode(jobTemplate.blockData.height);
        const blockHeightLengthByte = Buffer.from([blockHeightEncoded.length]);
        const padding = Buffer.alloc(stratum_constants_1.TOTAL_EXTRANONCE_SIZE_BYTES + (3 - blockHeightEncoded.length), 0);
        let script = Buffer.concat([blockHeightLengthByte, blockHeightEncoded, extra, padding]);
        if (script.length > MAX_SCRIPT_SIZE) {
            console.warn('Pool identifier is too long, removing the pool identifier');
            script = Buffer.concat([blockHeightLengthByte, blockHeightEncoded, padding]);
        }
        this.coinbaseTransaction.ins[0].script = script;
        this.coinbaseTransaction.addOutput(bitcoinjs.script.compile([bitcoinjs.opcodes.OP_RETURN, Buffer.concat([segwitMagicBits, jobTemplate.block.witnessCommit])]), 0);
        if ((this.coinbaseTransaction.weight() + jobTemplate.block.weight()) > MAX_BLOCK_WEIGHT) {
            console.warn('Block weight exceeds the maximum allowed weight, removing the pool identifier');
            let script = Buffer.concat([blockHeightLengthByte, blockHeightEncoded, padding]);
            this.coinbaseTransaction.ins[0].script = script;
        }
        const serializedCoinbaseTx = this.coinbaseTransaction.__toBuffer().toString('hex');
        const inputScript = this.coinbaseTransaction.ins[0].script.toString('hex');
        const partOneIndex = serializedCoinbaseTx.indexOf(inputScript) + inputScript.length;
        this.coinbasePart1 = serializedCoinbaseTx.slice(0, partOneIndex - (stratum_constants_1.TOTAL_EXTRANONCE_SIZE_BYTES * 2));
        this.coinbasePart2 = serializedCoinbaseTx.slice(partOneIndex);
        this.coinbasePart1Buffer = Buffer.from(this.coinbasePart1, 'hex');
        this.coinbasePart2Buffer = Buffer.from(this.coinbasePart2, 'hex');
    }
    cloneCoinbaseTransaction() {
        return bitcoinjs.Transaction.fromBuffer(this.coinbaseTransaction.toBuffer());
    }
    buildHeaderBuffer(jobTemplate, versionMask, nonce, extraNonce, extraNonce2, timestamp) {
        const coinbaseBuffer = Buffer.concat([
            this.coinbasePart1Buffer,
            Buffer.from(`${extraNonce}${extraNonce2}`, 'hex'),
            this.coinbasePart2Buffer,
        ]);
        const coinbaseHash = bitcoinjs.crypto.hash256(coinbaseBuffer);
        const merkleRoot = this.calculateMerkleRootHash(coinbaseHash, this.merkleBranchBuffers);
        let version = jobTemplate.block.version;
        if (versionMask !== undefined && versionMask != 0) {
            version = version ^ versionMask;
        }
        const header = Buffer.alloc(80);
        header.writeInt32LE(version, 0);
        jobTemplate.block.prevHash.copy(header, 4);
        merkleRoot.copy(header, 36);
        header.writeUInt32LE(timestamp, 68);
        header.writeUInt32LE(jobTemplate.block.bits, 72);
        header.writeUInt32LE(nonce, 76);
        return header;
    }
    copyAndUpdateBlock(jobTemplate, versionMask, nonce, extraNonce, extraNonce2, timestamp) {
        const testBlock = Object.assign(new bitcoinjs.Block(), jobTemplate.block);
        testBlock.transactions = jobTemplate.block.transactions.map(tx => {
            return Object.assign(new bitcoinjs.Transaction(), tx);
        });
        testBlock.transactions[0] = this.cloneCoinbaseTransaction();
        testBlock.nonce = nonce;
        if (versionMask !== undefined && versionMask != 0) {
            testBlock.version = (testBlock.version ^ versionMask);
        }
        const nonceScript = testBlock.transactions[0].ins[0].script.toString('hex');
        testBlock.transactions[0].ins[0].script = Buffer.from(`${nonceScript.substring(0, nonceScript.length - (stratum_constants_1.TOTAL_EXTRANONCE_SIZE_BYTES * 2))}${extraNonce}${extraNonce2}`, 'hex');
        testBlock.merkleRoot = this.calculateMerkleRootHash(testBlock.transactions[0].getHash(false), this.merkleBranchBuffers);
        testBlock.timestamp = timestamp;
        return testBlock;
    }
    calculateMerkleRootHash(newRoot, merkleBranches) {
        const bothMerkles = Buffer.alloc(64);
        bothMerkles.set(newRoot);
        for (let i = 0; i < merkleBranches.length; i++) {
            bothMerkles.set(merkleBranches[i], 32);
            newRoot = bitcoinjs.crypto.hash256(bothMerkles);
            bothMerkles.set(newRoot);
        }
        return bothMerkles.subarray(0, 32);
    }
    createCoinbaseTransaction(addresses, reward) {
        const coinbaseTransaction = new bitcoinjs.Transaction();
        coinbaseTransaction.version = 2;
        coinbaseTransaction.addInput(Buffer.alloc(32, 0), 0xffffffff, 0xffffffff);
        let rewardBalance = reward;
        addresses.forEach(recipientAddress => {
            const amount = Math.floor((recipientAddress.percent / 100) * reward);
            rewardBalance -= amount;
            coinbaseTransaction.addOutput(this.getPaymentScript(recipientAddress.address), amount);
        });
        coinbaseTransaction.outs[0].value += rewardBalance;
        const segwitWitnessReservedValue = Buffer.alloc(32, 0);
        coinbaseTransaction.ins[0].witness = [segwitWitnessReservedValue];
        return coinbaseTransaction;
    }
    getPaymentScript(address) {
        const addressInfo = (0, bitcoin_address_validation_1.getAddressInfo)(address);
        switch (addressInfo.type) {
            case bitcoin_address_validation_1.AddressType.p2wpkh: {
                return bitcoinjs.payments.p2wpkh({ address, network: this.network }).output;
            }
            case bitcoin_address_validation_1.AddressType.p2pkh: {
                return bitcoinjs.payments.p2pkh({ address, network: this.network }).output;
            }
            case bitcoin_address_validation_1.AddressType.p2sh: {
                return bitcoinjs.payments.p2sh({ address, network: this.network }).output;
            }
            case bitcoin_address_validation_1.AddressType.p2tr: {
                return bitcoinjs.payments.p2tr({ address, network: this.network }).output;
            }
            case bitcoin_address_validation_1.AddressType.p2wsh: {
                return bitcoinjs.payments.p2wsh({ address, network: this.network }).output;
            }
            default: {
                return Buffer.alloc(0);
            }
        }
    }
    response(jobTemplate) {
        const job = {
            id: null,
            method: eResponseMethod_1.eResponseMethod.MINING_NOTIFY,
            params: [
                this.jobId,
                this.swapEndianWords(jobTemplate.block.prevHash).toString('hex'),
                this.coinbasePart1,
                this.coinbasePart2,
                jobTemplate.merkle_branch,
                jobTemplate.block.version.toString(16),
                jobTemplate.block.bits.toString(16),
                jobTemplate.block.timestamp.toString(16),
                jobTemplate.blockData.clearJobs
            ]
        };
        return JSON.stringify(job) + '\n';
    }
    swapEndianWords(buffer) {
        const swappedBuffer = Buffer.alloc(buffer.length);
        for (let i = 0; i < buffer.length; i += 4) {
            swappedBuffer[i] = buffer[i + 3];
            swappedBuffer[i + 1] = buffer[i + 2];
            swappedBuffer[i + 2] = buffer[i + 1];
            swappedBuffer[i + 3] = buffer[i];
        }
        return swappedBuffer;
    }
}
exports.MiningJob = MiningJob;
//# sourceMappingURL=MiningJob.js.map
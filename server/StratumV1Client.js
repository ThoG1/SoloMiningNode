"use strict";
global.__thosRej = global.__thosRej || function (addr, why, d) {
    try {
        const slot = Math.floor(Date.now() / 600000) * 600000;
        const line = JSON.stringify({ t: slot, a: addr || '', w: why, d: d > 0 ? Math.round(d * 1000) / 1000 : undefined }) + '\n';
        require('fs').appendFile('/public-pool/DB/slot-rejected.jsonl', line, () => { });
    } catch (e) { }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StratumV1Client = void 0;
const bitcoinjs = require("bitcoinjs-lib");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const crypto = require("crypto");
const rxjs_1 = require("rxjs");
const timers_1 = require("timers");
const eRequestMethod_1 = require("./enums/eRequestMethod");
const eResponseMethod_1 = require("./enums/eResponseMethod");
const eStratumErrorCode_1 = require("./enums/eStratumErrorCode");
const MiningJob_1 = require("./MiningJob");
const AuthorizationMessage_1 = require("./stratum-messages/AuthorizationMessage");
const ConfigurationMessage_1 = require("./stratum-messages/ConfigurationMessage");
const MiningSubmitMessage_1 = require("./stratum-messages/MiningSubmitMessage");
const StratumErrorMessage_1 = require("./stratum-messages/StratumErrorMessage");
const SubscriptionMessage_1 = require("./stratum-messages/SubscriptionMessage");
const stratum_constants_1 = require("./stratum.constants");
const SuggestDifficultyMessage_1 = require("./stratum-messages/SuggestDifficultyMessage");
const StratumV1ClientStatistics_1 = require("./StratumV1ClientStatistics");
const TRUE_DIFF_ONE = 2.695953529101131e67;
const BLOCKED_USER_AGENT_LOG_INTERVAL_MS = 60 * 1000;
const VALIDATION_ERROR_LOG_INTERVAL_MS = 60 * 1000;
class StratumV1Client {
    constructor(socket, stratumV1JobsService, bitcoinRpcService, clientService, clientStatisticsService, notificationService, blocksService, configService, addressSettingsService, externalSharesService) {
        this.socket = socket;
        this.stratumV1JobsService = stratumV1JobsService;
        this.bitcoinRpcService = bitcoinRpcService;
        this.clientService = clientService;
        this.clientStatisticsService = clientStatisticsService;
        this.notificationService = notificationService;
        this.blocksService = blocksService;
        this.configService = configService;
        this.addressSettingsService = addressSettingsService;
        this.externalSharesService = externalSharesService;
        this.backgroundWork = [];
        this.stratumInitialized = false;
        this.usedSuggestedDifficulty = false;
        this.sessionDifficulty = 100000;
        this.hashRate = 0;
        this.buffer = '';
        this.connectionClosed = false;
        this.lastSentMiningJobTimestamp = null;
        this.miningSubmissionHashes = new Set();
        this.socket.on('data', (data) => {
            this.buffer += data.toString();
            let lines = this.buffer.split('\n');
            this.buffer = lines.pop() || '';
            (async () => {
                for (const m of lines.filter(l => l.length > 0)) {
                    if (this.connectionClosed || this.socket.destroyed || this.socket.writableEnded) {
                        break;
                    }
                    try {
                        await this.handleMessage(m);
                    }
                    catch (e) {
                        await this.socket.end();
                        console.error(e);
                    }
                }
            })();
        });
    }
    async destroy() {
        if (this.extraNonceAndSessionId) {
            await this.clientService.delete(this.extraNonceAndSessionId);
        }
        if (this.stratumSubscription != null) {
            this.stratumSubscription.unsubscribe();
        }
        this.backgroundWork.forEach(work => {
            (0, timers_1.clearInterval)(work);
        });
    }
    getRandomHexString() {
        const randomBytes = crypto.randomBytes(stratum_constants_1.EXTRANONCE1_SIZE_BYTES);
        return randomBytes.toString('hex');
    }
    async handleMessage(message) {
        let parsedMessage = null;
        try {
            parsedMessage = JSON.parse(message);
        }
        catch (e) {
            await this.socket.end();
            return;
        }
        switch (parsedMessage.method) {
            case eRequestMethod_1.eRequestMethod.SUBSCRIBE: {
                const subscriptionMessage = (0, class_transformer_1.plainToInstance)(SubscriptionMessage_1.SubscriptionMessage, parsedMessage);
                const validatorOptions = {
                    whitelist: true,
                };
                const errors = await (0, class_validator_1.validate)(subscriptionMessage, validatorOptions);
                if (errors.length === 0) {
                    if (this.isBlockedUserAgent(subscriptionMessage.userAgent)) {
                        this.logBlockedUserAgent(subscriptionMessage.userAgent);
                        this.closeSocket();
                        return;
                    }
                    if (this.sessionStart == null) {
                        this.sessionStart = new Date();
                        this.statistics = new StratumV1ClientStatistics_1.StratumV1ClientStatistics(this.clientStatisticsService);
                        this.extraNonceAndSessionId = this.getRandomHexString();
                        console.log(`New client ID: : ${this.extraNonceAndSessionId}, ${this.socket.remoteAddress}:${this.socket.remotePort}`);
                    }
                    this.clientSubscription = subscriptionMessage;
                    const success = await this.write(JSON.stringify(this.clientSubscription.response(this.extraNonceAndSessionId)) + '\n');
                    if (!success) {
                        return;
                    }
                }
                else {
                    console.error('Subscription validation error');
                    const err = new StratumErrorMessage_1.StratumErrorMessage(subscriptionMessage.id, eStratumErrorCode_1.eStratumErrorCode.OtherUnknown, 'Subscription validation error', errors).response();
                    console.error(err);
                    const success = await this.write(err);
                    if (!success) {
                        return;
                    }
                }
                break;
            }
            case eRequestMethod_1.eRequestMethod.CONFIGURE: {
                const configurationMessage = (0, class_transformer_1.plainToInstance)(ConfigurationMessage_1.ConfigurationMessage, parsedMessage);
                const validatorOptions = {
                    whitelist: true,
                };
                const errors = await (0, class_validator_1.validate)(configurationMessage, validatorOptions);
                if (errors.length === 0) {
                    this.clientConfiguration = configurationMessage;
                    const success = await this.write(JSON.stringify(this.clientConfiguration.response()) + '\n');
                    if (!success) {
                        return;
                    }
                }
                else {
                    console.error('Configuration validation error');
                    const err = new StratumErrorMessage_1.StratumErrorMessage(configurationMessage.id, eStratumErrorCode_1.eStratumErrorCode.OtherUnknown, 'Configuration validation error', errors).response();
                    console.error(err);
                    const success = await this.write(err);
                    if (!success) {
                        return;
                    }
                }
                break;
            }
            case eRequestMethod_1.eRequestMethod.AUTHORIZE: {
                const authorizationMessage = (0, class_transformer_1.plainToInstance)(AuthorizationMessage_1.AuthorizationMessage, parsedMessage);
                const validatorOptions = {
                    whitelist: true,
                };
                const errors = await (0, class_validator_1.validate)(authorizationMessage, validatorOptions);
                if (errors.length === 0) {
                    this.clientAuthorization = authorizationMessage;
                    if (this.clientSuggestedDifficulty == null && this.clientAuthorization.startingDiff != null && this.clientAuthorization.startingDiff > this.sessionDifficulty) {
                        this.sessionDifficulty = this.clientAuthorization.startingDiff;
                    }
                    const success = await this.write(JSON.stringify(this.clientAuthorization.response()) + '\n');
                    if (!success) {
                        return;
                    }
                }
                else {
                    console.error('Authorization validation error');
                    const err = new StratumErrorMessage_1.StratumErrorMessage(authorizationMessage.id, eStratumErrorCode_1.eStratumErrorCode.OtherUnknown, 'Authorization validation error', errors).response();
                    console.error(err);
                    const success = await this.write(err);
                    if (!success) {
                        return;
                    }
                }
                break;
            }
            case eRequestMethod_1.eRequestMethod.SUGGEST_DIFFICULTY: {
                if (this.usedSuggestedDifficulty == true) {
                    return;
                }
                const suggestDifficultyMessage = (0, class_transformer_1.plainToInstance)(SuggestDifficultyMessage_1.SuggestDifficulty, parsedMessage);
                const validatorOptions = {
                    whitelist: true,
                };
                const errors = await (0, class_validator_1.validate)(suggestDifficultyMessage, validatorOptions);
                if (errors.length === 0) {
                    this.clientSuggestedDifficulty = suggestDifficultyMessage;
                    this.sessionDifficulty = suggestDifficultyMessage.suggestedDifficulty;
                    const success = await this.write(JSON.stringify(this.clientSuggestedDifficulty.response(this.sessionDifficulty)) + '\n');
                    if (!success) {
                        return;
                    }
                    this.usedSuggestedDifficulty = true;
                }
                else {
                    console.error('Suggest difficulty validation error');
                    const err = new StratumErrorMessage_1.StratumErrorMessage(suggestDifficultyMessage.id, eStratumErrorCode_1.eStratumErrorCode.OtherUnknown, 'Suggest difficulty validation error', errors).response();
                    console.error(err);
                    const success = await this.write(err);
                    if (!success) {
                        return;
                    }
                }
                break;
            }
            case eRequestMethod_1.eRequestMethod.SUBMIT: {
                if (this.stratumInitialized == false) {
                    console.log('Submit before initalized');
                    await this.socket.end();
                    return;
                }
                const miningSubmitMessage = (0, class_transformer_1.plainToInstance)(MiningSubmitMessage_1.MiningSubmitMessage, parsedMessage);
                const validatorOptions = {
                    whitelist: true,
                };
                const errors = await (0, class_validator_1.validate)(miningSubmitMessage, validatorOptions);
                if (errors.length === 0 && this.stratumInitialized == true) {
                    const result = await this.handleMiningSubmission(miningSubmitMessage);
                    if (result == true) {
                        const success = await this.write(JSON.stringify(miningSubmitMessage.response()) + '\n');
                        if (!success) {
                            return;
                        }
                    }
                }
                else {
                    this.logValidationError('Mining Submit validation error', errors);
                    const err = new StratumErrorMessage_1.StratumErrorMessage(miningSubmitMessage.id, eStratumErrorCode_1.eStratumErrorCode.OtherUnknown, 'Mining Submit validation error', errors).response();
                    const success = await this.write(err);
                    if (!success) {
                        return;
                    }
                    this.closeSocket();
                    return;
                }
                break;
            }
        }
        if (this.clientSubscription != null
            && this.clientAuthorization != null
            && this.stratumInitialized == false) {
            await this.initStratum();
        }
    }
    async initStratum() {
        this.stratumInitialized = true;
        if (this.isBlockedUserAgent(this.clientSubscription.userAgent)) {
            this.logBlockedUserAgent(this.clientSubscription.userAgent);
            this.closeSocket();
            return;
        }
        switch (this.clientSubscription.userAgent) {
            case 'cpuminer': {
                this.sessionDifficulty = 0.1;
            }
        }
        if (this.clientSuggestedDifficulty == null) {
            const setDifficulty = JSON.stringify(new SuggestDifficultyMessage_1.SuggestDifficulty().response(this.sessionDifficulty));
            const success = await this.write(setDifficulty + '\n');
            if (!success) {
                return;
            }
        }
        this.stratumSubscription = this.stratumV1JobsService.newMiningJob$.subscribe(async (jobTemplate) => {
            try {
                if (jobTemplate.blockData.clearJobs) {
                    this.miningSubmissionHashes.clear();
                }
                await this.sendNewMiningJob(jobTemplate);
            }
            catch (e) {
                await this.socket.end();
                console.error(e);
            }
        });
        this.backgroundWork.push(setInterval(async () => {
            await this.checkDifficulty();
        }, 60 * 1000));
    }
    async sendNewMiningJob(jobTemplate) {
        let payoutInformation;
        const devFeeAddress = this.configService.get('DEV_FEE_ADDRESS');
        this.noFee = false;
        if (this.entity) {
            this.hashRate = this.statistics.hashRate;
            this.noFee = this.hashRate != 0 && this.hashRate < 50000000000000;
        }
        if (this.noFee || devFeeAddress == null || devFeeAddress.length < 1) {
            payoutInformation = [
                { address: this.clientAuthorization.address, percent: 100 }
            ];
        }
        else {
            payoutInformation = [
                { address: devFeeAddress, percent: 1.5 },
                { address: this.clientAuthorization.address, percent: 98.5 }
            ];
        }
        const networkConfig = this.configService.get('NETWORK');
        let network;
        if (networkConfig === 'mainnet') {
            network = bitcoinjs.networks.bitcoin;
        }
        else if (networkConfig === 'testnet') {
            network = bitcoinjs.networks.testnet;
        }
        else if (networkConfig === 'regtest') {
            network = bitcoinjs.networks.regtest;
        }
        else {
            throw new Error('Invalid network configuration');
        }
        const job = new MiningJob_1.MiningJob(this.configService, network, this.stratumV1JobsService.getNextId(), payoutInformation, jobTemplate);
        this.stratumV1JobsService.addJob(job);
        const success = await this.write(job.response(jobTemplate));
        if (!success) {
            return;
        }
        this.lastSentMiningJobTimestamp = jobTemplate.block.timestamp;
    }
    async ensureClientEntity() {
        if (this.entity != null) {
            return;
        }
        if (this.creatingEntity == null) {
            this.creatingEntity = (async () => {
                this.entity = await this.clientService.insert({
                    sessionId: this.extraNonceAndSessionId,
                    address: this.clientAuthorization.address,
                    clientName: this.clientAuthorization.worker,
                    userAgent: this.clientSubscription.userAgent,
                    startTime: new Date(),
                    bestDifficulty: 0
                });
            })();
        }
        await this.creatingEntity;
    }
    async handleMiningSubmission(submission) {
        const job = this.stratumV1JobsService.getJobById(submission.jobId);
        if (job == null) {
            global.__thosRej(this.clientAuthorization && this.clientAuthorization.address, 'JobNotFound', this.sessionDifficulty);
            const err = new StratumErrorMessage_1.StratumErrorMessage(submission.id, eStratumErrorCode_1.eStratumErrorCode.JobNotFound, 'Job not found').response();
            const success = await this.write(err);
            if (!success) {
                return false;
            }
            return false;
        }
        const jobTemplate = this.stratumV1JobsService.getJobTemplateById(job.jobTemplateId);
        if (jobTemplate == null) {
            global.__thosRej(this.clientAuthorization && this.clientAuthorization.address, 'JobNotFound', this.sessionDifficulty);
            const err = new StratumErrorMessage_1.StratumErrorMessage(submission.id, eStratumErrorCode_1.eStratumErrorCode.JobNotFound, 'Job Template not found').response();
            const success = await this.write(err);
            if (!success) {
                return false;
            }
            return false;
        }
        const submissionHash = [
            submission.jobId,
            submission.extraNonce2,
            submission.ntime,
            submission.nonce,
            submission.versionMask ?? ''
        ].join(':');
        if (this.miningSubmissionHashes.has(submissionHash)) {
            global.__thosRej(this.clientAuthorization && this.clientAuthorization.address, 'DuplicateShare', this.sessionDifficulty);
            const err = new StratumErrorMessage_1.StratumErrorMessage(submission.id, eStratumErrorCode_1.eStratumErrorCode.DuplicateShare, 'Duplicate share').response();
            const success = await this.write(err);
            if (!success) {
                return false;
            }
            return false;
        }
        else {
            this.miningSubmissionHashes.add(submissionHash);
        }
        const versionMask = parseInt(submission.versionMask, 16);
        const nonce = parseInt(submission.nonce, 16);
        const timestamp = parseInt(submission.ntime, 16);
        const header = job.buildHeaderBuffer(jobTemplate, versionMask, nonce, this.extraNonceAndSessionId, submission.extraNonce2, timestamp);
        const { submissionDifficulty } = this.calculateDifficulty(header);
        if (submissionDifficulty >= this.sessionDifficulty) {
            const success = await this.write(JSON.stringify(submission.response()) + '\n');
            if (!success) {
                return false;
            }
            if (submissionDifficulty >= jobTemplate.blockData.networkDifficulty) {
                console.log('!!! BLOCK FOUND !!!');
                const updatedJobBlock = job.copyAndUpdateBlock(jobTemplate, versionMask, nonce, this.extraNonceAndSessionId, submission.extraNonce2, timestamp);
                const blockHex = updatedJobBlock.toHex(false);
                const result = await this.bitcoinRpcService.SUBMIT_BLOCK(blockHex);
                await this.blocksService.save({
                    height: jobTemplate.blockData.height,
                    minerAddress: this.clientAuthorization.address,
                    worker: this.clientAuthorization.worker,
                    sessionId: this.extraNonceAndSessionId,
                    blockData: blockHex
                });
                await this.notificationService.notifySubscribersBlockFound(this.clientAuthorization.address, jobTemplate.blockData.height, updatedJobBlock, result);
                if (result == null) {
                    await this.addressSettingsService.resetBestDifficultyAndShares();
                }
            }
            await this.ensureClientEntity();
            try {
                await this.statistics.addShares(this.entity, this.sessionDifficulty);
                const now = new Date();
                if (this.entity.updatedAt == null || now.getTime() - this.entity.updatedAt.getTime() > 1000 * 60) {
                    await this.clientService.heartbeat(this.entity.address, this.entity.clientName, this.entity.sessionId, this.hashRate, now);
                    this.entity.updatedAt = now;
                }
            }
            catch (e) {
                console.log(e);
            }
            try {
                const slotMs = 600000;
                const slot = Math.floor(Date.now() / slotMs) * slotMs;
                const reg = (global.__thosBest = global.__thosBest || {});
                const addr = this.clientAuthorization.address;
                const cur = (reg[addr] = reg[addr] || { slot: 0, best: 0 });
                if (cur.slot !== slot) {
                    cur.slot = slot;
                    cur.best = 0;
                }
                if (Number.isFinite(submissionDifficulty) && submissionDifficulty > cur.best) {
                    cur.best = submissionDifficulty;
                    const line = JSON.stringify({ t: slot, a: addr, d: submissionDifficulty }) + '\n';
                    require('fs').appendFile('/public-pool/DB/slot-best.jsonl', line, () => { });
                }
            }
            catch (e) { }
            if (submissionDifficulty > this.entity.bestDifficulty) {
                await this.clientService.updateBestDifficultyIfHigher(this.extraNonceAndSessionId, submissionDifficulty);
                this.entity.bestDifficulty = submissionDifficulty;
                await this.addressSettingsService.updateBestDifficultyIfHigher(this.clientAuthorization.address, submissionDifficulty, this.entity.userAgent);
            }
            const externalShareSubmissionEnabled = this.configService.get('EXTERNAL_SHARE_SUBMISSION_ENABLED')?.toLowerCase() == 'true';
            const minimumDifficulty = parseFloat(this.configService.get('MINIMUM_DIFFICULTY')) || 1000000000000.0;
            if (externalShareSubmissionEnabled && submissionDifficulty >= minimumDifficulty) {
                this.externalSharesService.submitShare({
                    worker: this.clientAuthorization.worker,
                    address: this.clientAuthorization.address,
                    userAgent: this.clientSubscription.userAgent,
                    header: header.toString('hex'),
                    externalPoolName: 'SoloMiningNode'
                });
            }
        }
        else {
            global.__thosRej(this.clientAuthorization && this.clientAuthorization.address, 'LowDifficultyShare', this.sessionDifficulty);
            const err = new StratumErrorMessage_1.StratumErrorMessage(submission.id, eStratumErrorCode_1.eStratumErrorCode.LowDifficultyShare, 'Difficulty too low').response();
            const success = await this.write(err);
            if (!success) {
                return false;
            }
            return false;
        }
        return false;
    }
    async checkDifficulty() {
        const targetDiff = this.statistics.getSuggestedDifficulty(this.sessionDifficulty);
        if (targetDiff == null) {
            return;
        }
        if (targetDiff != this.sessionDifficulty) {
            this.sessionDifficulty = targetDiff;
            const data = JSON.stringify({
                id: null,
                method: eResponseMethod_1.eResponseMethod.SET_DIFFICULTY,
                params: [targetDiff]
            }) + '\n';
            await this.socket.write(data);
            const jobTemplate = await (0, rxjs_1.firstValueFrom)(this.stratumV1JobsService.newMiningJob$);
            const nextTimestamp = Math.max(jobTemplate.block.timestamp, Math.floor(Date.now() / 1000), (this.lastSentMiningJobTimestamp ?? 0) + 1);
            const refreshedJobTemplate = {
                ...jobTemplate,
                block: Object.assign(new bitcoinjs.Block(), jobTemplate.block, {
                    timestamp: nextTimestamp
                }),
                blockData: { ...jobTemplate.blockData, clearJobs: true }
            };
            await this.sendNewMiningJob(refreshedJobTemplate);
        }
    }
    calculateDifficulty(header) {
        const hashResult = bitcoinjs.crypto.hash256(header);
        const target = this.le256todouble(hashResult);
        const submissionDifficulty = target === 0 ? Number.POSITIVE_INFINITY : TRUE_DIFF_ONE / target;
        return { submissionDifficulty, submissionHash: hashResult.toString('hex') };
    }
    le256todouble(target) {
        let number = 0;
        for (let i = target.length - 1; i >= 0; i--) {
            number = number * 256 + target[i];
        }
        return number;
    }
    isBlockedUserAgent(userAgent) {
        const blockedUserAgents = this.configService.get('NON_COMPLIANT_USER_AGENTS')
            || this.configService.get('BLOCKED_USER_AGENTS')
            || this.configService.get('COMPLIANT_HEADERS');
        if (!blockedUserAgents || blockedUserAgents.trim() === '') {
            return false;
        }
        const blockedList = blockedUserAgents.split(',').map(ua => ua.trim().toLowerCase());
        const userAgentLower = userAgent.toLowerCase();
        return blockedList.some(blocked => blocked.length > 0 && userAgentLower.includes(blocked));
    }
    logBlockedUserAgent(userAgent) {
        const now = Date.now();
        const logState = StratumV1Client.blockedUserAgentLogState.get(userAgent);
        if (logState != null && now < logState.nextLogAt) {
            logState.suppressed += 1;
            return;
        }
        const suppressed = logState?.suppressed ?? 0;
        const suffix = suppressed > 0 ? ` (${suppressed} similar connections suppressed)` : '';
        console.log(`Blocked non-compliant connection from userAgent: ${userAgent}${suffix}`);
        StratumV1Client.blockedUserAgentLogState.set(userAgent, {
            nextLogAt: now + BLOCKED_USER_AGENT_LOG_INTERVAL_MS,
            suppressed: 0
        });
    }
    logValidationError(label, errors) {
        const now = Date.now();
        const signature = this.getValidationErrorSignature(errors);
        const sample = this.getValidationErrorSample(errors);
        const key = `${label}:${signature}`;
        const logState = StratumV1Client.validationErrorLogState.get(key);
        if (logState != null && now < logState.nextLogAt) {
            logState.suppressed += 1;
            return;
        }
        const suppressed = logState?.suppressed ?? 0;
        const suffix = suppressed > 0 ? ` (${suppressed} similar validation errors suppressed)` : '';
        console.warn(`${label}: ${signature}${sample}${suffix}`);
        StratumV1Client.validationErrorLogState.set(key, {
            nextLogAt: now + VALIDATION_ERROR_LOG_INTERVAL_MS,
            suppressed: 0,
            sample
        });
    }
    getValidationErrorSignature(errors) {
        if (errors.length === 0) {
            return 'unknown';
        }
        return errors.map(error => {
            const constraints = Object.keys(error.constraints ?? {}).sort().join('|') || 'invalid';
            return `${error.property}:${constraints}`;
        }).join(';');
    }
    getValidationErrorSample(errors) {
        const values = errors
            .map(error => error.value)
            .filter(value => value != null)
            .map(value => String(value).replace(/[\r\n]/g, '').slice(0, 64));
        if (values.length === 0) {
            return '';
        }
        return ` sample=${values.join(',')}`;
    }
    closeSocket() {
        this.connectionClosed = true;
        if (!this.socket.destroyed) {
            this.socket.destroy();
        }
    }
    async write(message) {
        try {
            if (!this.socket.destroyed && !this.socket.writableEnded) {
                await new Promise((resolve, reject) => {
                    this.socket.write(message, (error) => {
                        if (error) {
                            reject(error);
                        }
                        else {
                            resolve(true);
                        }
                    });
                });
                return true;
            }
            else {
                console.error(`Error: Cannot write to closed or ended socket. ${this.extraNonceAndSessionId} ${message}`);
                this.destroy();
                if (!this.socket.destroyed) {
                    this.socket.destroy();
                }
                return false;
            }
        }
        catch (error) {
            this.destroy();
            if (!this.socket.writableEnded) {
                await this.socket.end();
            }
            else if (!this.socket.destroyed) {
                this.socket.destroy();
            }
            console.error(`Error occurred while writing to socket: ${this.extraNonceAndSessionId}`, error);
            return false;
        }
    }
}
exports.StratumV1Client = StratumV1Client;
StratumV1Client.blockedUserAgentLogState = new Map();
StratumV1Client.validationErrorLogState = new Map();
//# sourceMappingURL=StratumV1Client.js.map
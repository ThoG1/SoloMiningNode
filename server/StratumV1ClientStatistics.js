"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StratumV1ClientStatistics = void 0;
const CACHE_SIZE = 30;
const TARGET_SUBMISSION_PER_SECOND = 5;
const MIN_DIFF = 0.00001;
class StratumV1ClientStatistics {
    constructor(clientStatisticsService) {
        this.clientStatisticsService = clientStatisticsService;
        this.shares = 0;
        this.acceptedCount = 0;
        this.submissionCache = [];
        this.currentTimeSlot = null;
        this.lastSave = null;
        this.hashRate = 0;
        this.previousShares = 0;
        this.submissionCacheStart = new Date();
    }
    async addShares(client, targetDifficulty) {
        var coeff = 1000 * 60 * 10;
        var date = new Date();
        var timeSlot = new Date(Math.floor(date.getTime() / coeff) * coeff).getTime();
        if (this.submissionCache.length > CACHE_SIZE) {
            this.submissionCache.shift();
        }
        this.submissionCache.push({
            time: date,
            difficulty: targetDifficulty,
        });
        if (this.currentTimeSlot == null) {
            this.previousTimeSlotTime = new Date();
            this.currentTimeSlotTime = new Date();
            this.currentTimeSlot = timeSlot;
            this.shares += targetDifficulty;
            this.acceptedCount++;
            await this.clientStatisticsService.insert({
                time: this.currentTimeSlot,
                shares: this.shares,
                acceptedCount: this.acceptedCount,
                address: client.address,
                clientName: client.clientName,
                sessionId: client.sessionId
            });
            this.lastSave = new Date().getTime();
        }
        else if (this.currentTimeSlot != timeSlot) {
            await this.clientStatisticsService.update({
                time: this.currentTimeSlot,
                shares: this.shares,
                acceptedCount: this.acceptedCount,
                address: client.address,
                clientName: client.clientName,
                sessionId: client.sessionId
            });
            this.previousShares = this.shares;
            this.previousTimeSlotTime = this.currentTimeSlotTime;
            this.currentTimeSlotTime = new Date();
            this.currentTimeSlot = timeSlot;
            this.shares = targetDifficulty;
            this.acceptedCount = 1;
            await this.clientStatisticsService.insert({
                time: this.currentTimeSlot,
                shares: this.shares,
                acceptedCount: this.acceptedCount,
                address: client.address,
                clientName: client.clientName,
                sessionId: client.sessionId
            });
            this.lastSave = new Date().getTime();
        }
        else if ((date.getTime() - 5 * 1000) > this.lastSave) {
            this.shares += targetDifficulty;
            this.acceptedCount++;
            await this.clientStatisticsService.update({
                time: this.currentTimeSlot,
                shares: this.shares,
                acceptedCount: this.acceptedCount,
                address: client.address,
                clientName: client.clientName,
                sessionId: client.sessionId
            });
            this.lastSave = new Date().getTime();
        }
        else {
            this.shares += targetDifficulty;
            this.acceptedCount++;
            if (this.shares > 0) {
                const time = new Date().getTime() - this.previousTimeSlotTime.getTime();
                this.hashRate = ((this.previousShares + this.shares) * 4294967296) / (time / 1000);
            }
        }
    }
    getSuggestedDifficulty(clientDifficulty) {
        if (this.submissionCache.length < 5) {
            if ((new Date().getTime() - this.submissionCacheStart.getTime()) / 1000 > 60) {
                return this.nearestPowerOfTwo(clientDifficulty / 6);
            }
            else {
                return null;
            }
        }
        const sum = this.submissionCache.reduce((pre, cur) => {
            pre += cur.difficulty;
            return pre;
        }, 0);
        const diffSeconds = (this.submissionCache[this.submissionCache.length - 1].time.getTime() - this.submissionCache[0].time.getTime()) / 1000;
        const difficultyPerSecond = sum / diffSeconds;
        const targetDifficulty = difficultyPerSecond * TARGET_SUBMISSION_PER_SECOND;
        if ((clientDifficulty * 2) < targetDifficulty || (clientDifficulty / 2) > targetDifficulty) {
            return this.nearestPowerOfTwo(targetDifficulty);
        }
        return null;
    }
    nearestPowerOfTwo(val) {
        if (val === 0) {
            return null;
        }
        if (val < MIN_DIFF) {
            return MIN_DIFF;
        }
        let x = val | (val >> 1);
        x = x | (x >> 2);
        x = x | (x >> 4);
        x = x | (x >> 8);
        x = x | (x >> 16);
        x = x | (x >> 32);
        const res = x - (x >> 1);
        if (res == 0 && val * 100 < MIN_DIFF) {
            return MIN_DIFF;
        }
        if (res == 0) {
            return this.nearestPowerOfTwo(val * 100) / 100;
        }
        return res;
    }
}
exports.StratumV1ClientStatistics = StratumV1ClientStatistics;
//# sourceMappingURL=StratumV1ClientStatistics.js.map
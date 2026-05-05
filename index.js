const { Client, GatewayIntentBits } = require("discord.js");
const fs = require("fs");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

const TOKEN = process.env.TOKEN;

/* ---------------- DOUBLE POINT STATE ---------------- */

let doublePoints = {
    active: false,
    multiplier: 1,
    endTime: 0,
    lastUsed: 0
};

/* ---------------- DATA ---------------- */

function loadData() {
    if (!fs.existsSync("./data.json")) return {};
    return JSON.parse(fs.readFileSync("./data.json"));
}

function saveData(data) {
    fs.writeFileSync("./data.json", JSON.stringify(data, null, 2));
}

function getUser(data, id) {
    if (!data[id]) {
        data[id] = {
            // LIFETIME
            days: 0,
            ops: 0,
            recruits: 0,

            // WEEKLY
            weekly: {
                days: 0,
                ops: 0,
                recruits: 0
            },

            // WINS
            wins: {
                first: 0,
                second: 0,
                third: 0
            },

            lastDayLog: 0,
            recruitedUsers: []
        };
    }

    // fix older users
    if (!data[id].weekly) {
        data[id].weekly = { days: 0, ops: 0, recruits: 0 };
    }

    if (!data[id].wins) {
        data[id].wins = { first: 0, second: 0, third: 0 };
    }

    if (!Array.isArray(data[id].recruitedUsers)) {
        data[id].recruitedUsers = [];
    }

    return data[id];
}

/* ---------------- POINT SYSTEM ---------------- */

function getPoints(user) {
    const base = (user.days * 3) + (user.ops * 1) + (user.recruits * 7);
    return base;
}

function getWeeklyPoints(user) {
    let base = (user.weekly.days * 3) + (user.weekly.ops * 1) + (user.weekly.recruits * 7);
    return doublePoints.active ? base * 2 : base;
}

/* ---------------- READY ---------------- */
function isMidnight(date) {
    return date.getHours() === 0 && date.getMinutes() === 0;
}
client.on("ready", () => {
    console.log("Bot is online");

    startTimeSystems();
});

/* ---------------- HELPERS ---------------- */

function hasRole(member, roles) {
    return member.roles.cache.some(r => roles.includes(r.name));
}

/* ---------------- COMMANDS ---------------- */

client.on("messageCreate", async (message) => {
    if (message.author.bot) return;

    const data = loadData();
    const user = getUser(data, message.author.id);
    const member = message.member;

    const systemMemory = message.guild.channels.cache.find(c => c.name === "system-memory");
    const announcement = message.guild.channels.cache.find(c => c.name === "announcements");

    /* FORCE LOG CHANNEL */
    if (message.content.startsWith("!log") && message.channel.name !== "gang-logs") {
        return message.reply("❌ Use #gang-logs only.");
    }

    /* LOG DAY */
    if (message.content === "!log day") {
        const now = Date.now();
        const cooldown = 20 * 60 * 60 * 1000;

        if (now - user.lastDayLog < cooldown) {
            return message.reply("⏳ 20 hour cooldown.");
        }

        user.days += 1;
        user.weekly.days += 1;
        user.lastDayLog = now;

        saveData(data);

        return message.reply(`📅 +1 Day | Weekly Points: ${getWeeklyPoints(user)}`);
    }

    /* LOG OPERATION */
    if (message.content === "!log operation") {
        user.ops += 1;
        user.weekly.ops += 1;

        saveData(data);

        return message.reply(`⚔️ +1 Operation | Weekly Points: ${getWeeklyPoints(user)}`);
    }

    /* LOG RECRUIT */
    if (message.content.startsWith("!log recruit")) {
        const target = message.mentions.users.first();

        if (!target) return message.reply("❌ Mention a user.");
        if (target.bot) return message.reply("❌ Cannot recruit bots.");
        if (target.id === message.author.id) return message.reply("❌ Cannot recruit yourself.");

        if (user.recruitedUsers.includes(target.id)) {
            return message.reply("❌ Already recruited.");
        }

        user.recruits += 1;
        user.weekly.recruits += 1;
        user.recruitedUsers.push(target.id);

        saveData(data);

        return message.reply(`👥 Recruit logged | Weekly Points: ${getWeeklyPoints(user)}`);
    }

    /* STATS */
    if (message.content === "!stats") {
        return message.reply(
`📊 YOUR STATS

🏆 Lifetime:
Days: ${user.days}
Ops: ${user.ops}
Recruits: ${user.recruits}
Points: ${getPoints(user)}

🔥 Weekly:
Days: ${user.weekly.days}
Ops: ${user.weekly.ops}
Recruits: ${user.weekly.recruits}
Points: ${getWeeklyPoints(user)}`
        );
    }

    /* WINS */
    if (message.content === "!wins") {
        return message.reply(
`🏆 WINS

🥇 First: ${user.wins.first}
🥈 Second: ${user.wins.second}
🥉 Third: ${user.wins.third}`
        );
    }

    /* LEADERBOARD (WEEKLY) */
    if (message.content === "!leaderboard") {
        const sorted = Object.entries(data)
            .sort((a, b) => getWeeklyPoints(b[1]) - getWeeklyPoints(a[1]))
            .slice(0, 10);

        let msg = "🏆 WEEKLY LEADERBOARD\n\n";

        for (let i = 0; i < sorted.length; i++) {
            const [id, u] = sorted[i];
            const usr = await client.users.fetch(id).catch(() => null);
            msg += `${i + 1}. ${usr?.username || "Unknown"} - ${getWeeklyPoints(u)} pts\n`;
        }

        return message.reply(msg);
    }

    saveData(data);
});

/* ---------------- WEEKLY RESET ---------------- */

function startWeeklyReset() {
    setInterval(async () => {
        const data = loadData();

        // FIND CHANNEL
        const guild = client.guilds.cache.first();
        if (!guild) return;

        const winnersChannel = guild.channels.cache.find(
            c => c.name === "🏆│weekly-winners"
        );

        // SORT WEEKLY LEADERBOARD
        const sorted = Object.entries(data)
            .sort((a, b) => getWeeklyPoints(b[1]) - getWeeklyPoints(a[1]));

        const top3 = sorted.slice(0, 3);

        let announcement = "🏆 **WEEKLY WINNERS** 🏆\n\n";

        // BUILD MESSAGE
        for (let i = 0; i < top3.length; i++) {
            const [id, stats] = top3[i];
            const user = await client.users.fetch(id).catch(() => null);

            const name = user ? user.username : "Unknown";
            const points = getWeeklyPoints(stats);

            if (i === 0) announcement += `🥇 1st — ${name} (${points} pts)\n`;
            if (i === 1) announcement += `🥈 2nd — ${name} (${points} pts)\n`;
            if (i === 2) announcement += `🥉 3rd — ${name} (${points} pts)\n`;
        }

        announcement += "\n🔥 Great work this week. New cycle begins now.";

        // GIVE WINS
        if (top3[0]) getUser(data, top3[0][0]).wins.first++;
        if (top3[1]) getUser(data, top3[1][0]).wins.second++;
        if (top3[2]) getUser(data, top3[2][0]).wins.third++;

        // SEND MESSAGE
        if (winnersChannel) {
            winnersChannel.send(`@everyone\n\n${announcement}`);
        }

        // RESET WEEKLY STATS
        for (const id in data) {
            data[id].weekly = { days: 0, ops: 0, recruits: 0 };
        }

        saveData(data);

        console.log("Weekly winners announced & reset complete");

    }, 7 * 24 * 60 * 60 * 1000);
}

function startTimeSystems() {

    setInterval(async () => {
        const now = new Date();

        if (!isMidnight(now)) return;

        const data = loadData();

        const guild = client.guilds.cache.first();
        if (!guild) return;

        const dailyChannel = guild.channels.cache.find(c => c.name === "🎖️│daily-leaderboard");
        const weeklyChannel = guild.channels.cache.find(c => c.name === "🏆│weekly-winners");

        /* ---------------- DAILY LEADERBOARD ---------------- */

        if (dailyChannel) {
            const sorted = Object.entries(data)
                .sort((a, b) => getWeeklyPoints(b[1]) - getWeeklyPoints(a[1]))
                .slice(0, 5);

            let msg = "🎖️ **DAILY LEADERBOARD** 🎖️\n\n";

            for (let i = 0; i < sorted.length; i++) {
                const [id, u] = sorted[i];
                const usr = await client.users.fetch(id).catch(() => null);

                msg += `${i + 1}. ${usr?.username || "Unknown"} — ${getWeeklyPoints(u)} pts\n`;
            }

            msg += "\n🔥 Keep grinding.";

            dailyChannel.send(msg);
        }

        /* ---------------- WEEKLY (SATURDAY ONLY) ---------------- */

        if (now.getDay() === 6) { // 6 = Saturday

            const sorted = Object.entries(data)
                .sort((a, b) => getWeeklyPoints(b[1]) - getWeeklyPoints(a[1]));

            const top3 = sorted.slice(0, 3);

            let msg = "🏆 **WEEKLY WINNERS** 🏆\n\n";

            for (let i = 0; i < top3.length; i++) {
                const [id, stats] = top3[i];
                const user = await client.users.fetch(id).catch(() => null);

                const name = user ? user.username : "Unknown";
                const pts = getWeeklyPoints(stats);

                if (i === 0) msg += `🥇 1st — ${name} (${pts} pts)\n`;
                if (i === 1) msg += `🥈 2nd — ${name} (${pts} pts)\n`;
                if (i === 2) msg += `🥉 3rd — ${name} (${pts} pts)\n`;
            }

            msg += "\n🔥 New week starts now.";

            // GIVE WINS
            if (top3[0]) getUser(data, top3[0][0]).wins.first++;
            if (top3[1]) getUser(data, top3[1][0]).wins.second++;
            if (top3[2]) getUser(data, top3[2][0]).wins.third++;

            // RESET WEEKLY
            for (const id in data) {
                data[id].weekly = { days: 0, ops: 0, recruits: 0 };
            }

            saveData(data);

            if (weeklyChannel) {
                weeklyChannel.send(`@everyone\n\n${msg}`);
            }

            console.log("Weekly reset + winners posted");
        }

    }, 60000); // check every 60 seconds
}
/* ---------------- LOGIN ---------------- */

client.login(TOKEN);
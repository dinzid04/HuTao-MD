const jadwal = require('../../services/jadwalnonton');
const menuRenderer = require('../../services/menu-renderer');

const POPULAR_CITIES = [
    { slug: 'jakarta', name: 'Jakarta' },
    { slug: 'bandung', name: 'Bandung' },
    { slug: 'surabaya', name: 'Surabaya' },
    { slug: 'bekasi', name: 'Bekasi' },
    { slug: 'bogor', name: 'Bogor' },
    { slug: 'depok', name: 'Depok' },
    { slug: 'tangerang', name: 'Tangerang' },
    { slug: 'medan', name: 'Medan' },
    { slug: 'semarang', name: 'Semarang' },
    { slug: 'yogyakarta', name: 'Yogyakarta' },
    { slug: 'makassar', name: 'Makassar' },
    { slug: 'bali', name: 'Bali (Denpasar)' },
    { slug: 'palembang', name: 'Palembang' },
    { slug: 'malang', name: 'Malang' },
    { slug: 'batam', name: 'Batam' }
];

async function sendCinemaCard({ Dinz, m, botCtx, text, imageUrl, buttons = [] }) {
    const identity = botCtx?.getBotIdentity ? botCtx.getBotIdentity(Dinz) : {};
    const footer = `© ${identity.botname || global.botname || 'HuTao - MD'} • Jadwal Bioskop`;
    const fallbackImg = imageUrl || identity?.image?.menu || global.image?.menu || '';

    if (Array.isArray(buttons) && buttons.length > 0 && typeof menuRenderer.sendInteractiveCard === 'function') {
        try {
            const ok = await menuRenderer.sendInteractiveCard({
                Dinz,
                m,
                text,
                footer,
                buttons,
                imageUrl: fallbackImg
            });
            if (ok !== false) return true;
        } catch (_) {}
    }

    if (fallbackImg && /^https?:\/\//i.test(fallbackImg)) {
        const sent = await Dinz.sendMessage(m.chat, { image: { url: fallbackImg }, caption: text }, { quoted: m }).catch(() => null);
        if (sent) return true;
    }
    await Dinz.sendMessage(m.chat, { text }, { quoted: m });
    return true;
}

module.exports = {
    name: 'bioskop',
    category: 'search',
    menuCommands: ['bioskop', 'jadwalbioskop'],
    commands: ['bioskop', 'jadwalbioskop', 'cekbioskop', 'filmbioskop', 'jadwalnonton'],

    async execute(ctx) {
        const { Dinz, m, args, text, command, usedPrefix = '.', isCreator, Reply, checkLimit, addLimit, botCtx } = ctx;

        if (checkLimit(m.sender, isCreator)) return Reply(global.mess.limit);

        const sub = String(args[0] || '').toLowerCase().trim();

        if (!sub || sub === 'menu') {
            await Dinz.sendMessage(m.chat, { react: { text: '🎬', key: m.key } }).catch(() => {});
            try {
                const [nowList, allCities] = await Promise.all([
                    jadwal.getNowPlaying().catch(() => []),
                    jadwal.getCities().catch(() => [])
                ]);
                const topPoster = nowList[0]?.poster || '';
                const topTitles = nowList.slice(0, 4).map((x, i) => `> ${i + 1}. ${x.title}`).join('\n');

                const caption =
                    `\`🎬 JADWAL FILM BIOSKOP INDONESIA\`\n` +
                    `> ◦ *Total Daerah :* ${allCities.length || POPULAR_CITIES.length} kota tersedia\n` +
                    `${topTitles ? `\n*Sedang Tayang:*\n${topTitles}\n` : ''}` +
                    `\nPilih kota dari tombol di bawah atau ketik \`${usedPrefix}${command} <kota>\`.`;

                const sections = [
                    {
                        title: '⭐ Kota Populer',
                        rows: POPULAR_CITIES.map((c) => ({
                            title: `🏙️ ${c.name}`,
                            description: `Lihat bioskop & jadwal di ${c.name}`,
                            id: `${usedPrefix}${command} kota ${c.slug} 1`
                        }))
                    }
                ];

                if (allCities.length) {
                    const groups = [
                        { label: '📍 Daerah A - G', test: (n) => /^[a-g]/i.test(n) },
                        { label: '📍 Daerah H - M', test: (n) => /^[h-m]/i.test(n) },
                        { label: '📍 Daerah N - S', test: (n) => /^[n-s]/i.test(n) },
                        { label: '📍 Daerah T - Z', test: (n) => /^[t-z]/i.test(n) }
                    ];
                    for (const grp of groups) {
                        const rows = allCities
                            .filter((c) => grp.test(c.name))
                            .map((c) => ({
                                title: c.name.slice(0, 24),
                                description: `Cek bioskop & jadwal di ${c.name}`,
                                id: `${usedPrefix}${command} kota ${c.slug} 1`
                            }));
                        if (rows.length) sections.push({ title: grp.label, rows });
                    }
                }

                await sendCinemaCard({
                    Dinz, m, botCtx,
                    text: caption,
                    imageUrl: topPoster,
                    buttons: [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: `🏙️ Pilih Kota (${allCities.length || POPULAR_CITIES.length})`,
                                sections
                            })
                        },
                        {
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({
                                display_text: '🎬 Film Tayang',
                                id: `${usedPrefix}${command} film`
                            })
                        },
                        {
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({
                                display_text: '📍 Daftar Kota Teks',
                                id: `${usedPrefix}${command} daerah`
                            })
                        }
                    ]
                });
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat data bioskop: ${err?.message || err}`);
            }
            return true;
        }

        if (['film', 'nowplaying', 'tayang'].includes(sub)) {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const list = await jadwal.getNowPlaying();
                if (!list.length) return Reply('❌ Daftar film sedang tayang tidak ditemukan.');
                const slice = list.slice(0, 10);
                const lines = slice.map((f, i) => `> *${i + 1}.* ${f.title} (${f.duration})\n>    _${f.genre}_`).join('\n');
                const caption = `\`🎬 FILM SEDANG TAYANG (${list.length})\`\n\n${lines}\n\nPilih kota untuk cek jam tayang:`;

                const cityRows = POPULAR_CITIES.slice(0, 10).map((c) => ({
                    title: `🏙️ ${c.name}`,
                    description: `Cek bioskop & jadwal di ${c.name}`,
                    id: `${usedPrefix}${command} kota ${c.slug} 1`
                }));

                await sendCinemaCard({
                    Dinz, m, botCtx,
                    text: caption,
                    imageUrl: slice[0]?.poster || '',
                    buttons: [
                        {
                            name: 'single_select',
                            buttonParamsJson: JSON.stringify({
                                title: '🏙️ Cek Jadwal per Kota',
                                sections: [{ title: 'Pilih Kota', rows: cityRows }]
                            })
                        },
                        {
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({
                                display_text: '🎬 Menu Bioskop',
                                id: `${usedPrefix}${command}`
                            })
                        }
                    ]
                });
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat film tayang: ${err?.message || err}`);
            }
            return true;
        }

        if (['daerah', 'listkota', 'semuakota'].includes(sub)) {
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const cities = await jadwal.getCities();
                const names = cities.map((c) => c.name).join(', ');
                await Reply(
                    `\`📍 DAFTAR KOTA BIOSKOP (${cities.length})\`\n\n` +
                    `${names}\n\n` +
                    `Ketik \`${usedPrefix}${command} <nama_kota>\` untuk melihat bioskop di kota tersebut.`
                );
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat daftar kota: ${err?.message || err}`);
            }
            return true;
        }

        if (sub === 'jadwal') {
            const relPath = args.slice(1).join(' ').trim();
            if (!relPath) return Reply(`❌ Pilih bioskop dulu lewat \`${usedPrefix}${command} <kota>\`.`);
            await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
            try {
                const data = await jadwal.getTheaterSchedule(relPath);
                if (!data.movies.length) {
                    return Reply(`ℹ️ Belum ada jadwal tayang hari ini di *${data.theaterName}*.`);
                }

                const blocks = data.movies.slice(0, 7).map((mv, idx) => {
                    const schedLines = mv.schedules.slice(0, 2).map((sc) =>
                        `>    ${sc.studio} (${sc.price}): ${sc.times.slice(0, 7).join(', ')}`
                    ).join('\n');
                    return `> *${idx + 1}. ${mv.title}*${mv.rating ? ` [${mv.rating}]` : ''}\n${schedLines}`;
                });

                const moreNote = data.movies.length > 7 ? `\n_...+${data.movies.length - 7} film lainnya._` : '';
                const caption = `\`🎟️ ${data.theaterName.toUpperCase()}\`\n\n${blocks.join('\n\n')}${moreNote}`;
                const citySlug = relPath.match(/\/di-([a-z0-9-]+)\//i)?.[1] || 'jakarta';

                await sendCinemaCard({
                    Dinz, m, botCtx,
                    text: caption.slice(0, 980),
                    imageUrl: data.movies[0]?.poster || '',
                    buttons: [
                        {
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({
                                display_text: '🏢 Bioskop Lain',
                                id: `${usedPrefix}${command} kota ${citySlug} 1`
                            })
                        },
                        {
                            name: 'quick_reply',
                            buttonParamsJson: JSON.stringify({
                                display_text: '🏙️ Ganti Kota',
                                id: `${usedPrefix}${command}`
                            })
                        }
                    ]
                });
                addLimit(m.sender, isCreator);
                await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
            } catch (err) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Gagal memuat jadwal bioskop: ${err?.message || err}`);
            }
            return true;
        }

        const isKotaCmd = sub === 'kota';
        const cityQuery = isKotaCmd ? String(args[1] || '') : String(text || '').replace(/\s+\d+$/, '').trim();
        const pageNum = isKotaCmd ? Math.max(1, Number(args[2]) || 1) : 1;

        await Dinz.sendMessage(m.chat, { react: { text: '⏳', key: m.key } }).catch(() => {});
        try {
            const city = await jadwal.findCity(cityQuery);
            if (!city) {
                await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
                return Reply(`❌ Kota *${cityQuery}* tidak ditemukan.\n> Cek semua kota: \`${usedPrefix}${command} daerah\``);
            }

            const res = await jadwal.getTheatersByCity(city.slug, pageNum);
            if (!res.theaters.length) {
                return Reply(`ℹ️ Tidak ditemukan daftar bioskop di *${city.name}* (Halaman ${pageNum}).`);
            }

            const nowList = await jadwal.getNowPlaying().catch(() => []);
            const slice = res.theaters.slice(0, 15);
            const rows = slice.map((t) => ({
                title: t.name.slice(0, 24),
                description: (t.address || `Lihat jadwal & harga tiket ${t.name}`).slice(0, 60),
                id: `${usedPrefix}${command} jadwal ${t.relPath}`
            }));

            const caption =
                `\`🏢 BIOSKOP DI ${city.name.toUpperCase()} (Hal. ${pageNum})\`\n` +
                `> ◦ *Tersedia :* ${res.theaters.length} bioskop\n` +
                `> Klik tombol di bawah untuk lihat jadwal film & harga tiket hari ini.`;

            const buttons = [
                {
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: `🏢 Pilih Bioskop (${slice.length})`,
                        sections: [{ title: `Bioskop ${city.name}`, rows }]
                    })
                }
            ];
            if (res.hasNext) {
                buttons.push({
                    name: 'quick_reply',
                    buttonParamsJson: JSON.stringify({
                        display_text: `➡️ Halaman ${pageNum + 1}`,
                        id: `${usedPrefix}${command} kota ${city.slug} ${pageNum + 1}`
                    })
                });
            }
            buttons.push({
                name: 'quick_reply',
                buttonParamsJson: JSON.stringify({
                    display_text: '🏙️ Ganti Kota',
                    id: `${usedPrefix}${command}`
                })
            });

            await sendCinemaCard({
                Dinz, m, botCtx,
                text: caption,
                imageUrl: nowList[0]?.poster || '',
                buttons
            });
            addLimit(m.sender, isCreator);
            await Dinz.sendMessage(m.chat, { react: { text: '✅', key: m.key } }).catch(() => {});
        } catch (err) {
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal memuat bioskop: ${err?.message || err}`);
        }
        return true;
    }
};

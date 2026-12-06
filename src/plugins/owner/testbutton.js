const fs = require('fs');
const path = require('path');
const { generateWAMessageFromContent, prepareWAMessageMedia, proto } = require('@whiskeysockets/baileys');

const SAMPLE_IMG = 'https://files.catbox.moe/z913tc.jpg';

function findLocalAudioSample() {
    const candidates = [
        path.join(process.cwd(), 'assets', 'media', 'menu.mp3'),
        path.join(process.cwd(), 'assets', 'media', 'menu.ogg'),
        path.join(process.cwd(), 'assets', 'media', 'menu.m4a')
    ];
    for (const fp of candidates) {
        if (fs.existsSync(fp)) return fp;
    }
    return null;
}

module.exports = {
    name: 'testbutton',
    category: 'owner',
    menuCommands: ['testbutton', 'btnmodel'],
    commands: ['testbutton', 'btnmodel', 'testbtn', 'buttonmodel'],

    async execute(ctx) {
        const { Dinz, m, args, isCreator, Reply, usedPrefix = '.' } = ctx;
        if (!isCreator) return Reply(global.mess.owner);

        const model = String(args[0] || '').toLowerCase().trim();
        const p = usedPrefix || '.';

        if (!model || model === 'menu' || model === 'help') {
            const listMsg = generateWAMessageFromContent(m.chat, {
                viewOnceMessage: {
                    message: {
                        interactiveMessage: proto.Message.InteractiveMessage.create({
                            body: proto.Message.InteractiveMessage.Body.create({
                                text:
                                    `\`🧪 UJI COBA MODEL BUTTON WA (1–14)\`\n\n` +
                                    `Pilih salah satu model button di bawah untuk menguji tampilannya di WhatsApp:\n\n` +
                                    `*📌 Model Standar (1–7):*\n` +
                                    `> 1. \`${p}testbutton 1\` — Native Flow Quick Reply\n` +
                                    `> 2. \`${p}testbutton 2\` — Mixed CTA (URL + Copy + Quick Reply)\n` +
                                    `> 3. \`${p}testbutton 3\` — Single Select Dropdown List\n` +
                                    `> 4. \`${p}testbutton 4\` — Interactive Card + Header Gambar\n` +
                                    `> 5. \`${p}testbutton 5\` — Carousel Cards (3 Slide Geser)\n` +
                                    `> 6. \`${p}testbutton 6\` — Legacy ButtonsMessage\n` +
                                    `> 7. \`${p}testbutton 7\` — Legacy ListMessage\n\n` +
                                    `*✨ Model Baru ala @itsliaaa/baileys (8–14):*\n` +
                                    `> 8. \`${p}testbutton 8\` — Offer Coupon + Webview + Call + Copy\n` +
                                    `> 9. \`${p}testbutton 9\` — Bottom Sheet Option List\n` +
                                    `> 10. \`${p}testbutton 10\` — Native Flow + Audio Footer\n` +
                                    `> 11. \`${p}testbutton 11\` — Hydrated Template (Image+URL+Call)\n` +
                                    `> 12. \`${p}testbutton 12\` — Buttons + Native Flow Hybrid\n` +
                                    `> 13. \`${p}testbutton 13\` — Carousel Pro (Offer + Sheet + Webview)\n` +
                                    `> 14. \`${p}testbutton 14\` — Interactive Order & Payment Card\n` +
                                    `> 15. \`${p}testbutton 15\` — Nested Bottom Sheet Multi-Select (Kategori → Cmd)`
                            }),
                            footer: proto.Message.InteractiveMessage.Footer.create({
                                text: 'HuTao-MD • Button Playground v2'
                            }),
                            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                buttons: [
                                    {
                                        name: 'single_select',
                                        buttonParamsJson: JSON.stringify({
                                            title: '🧪 Pilih Model Button (1–14)',
                                            sections: [{
                                                title: 'Model Standar (1–7)',
                                                rows: [
                                                    { title: '1. Quick Reply', description: 'Tombol klik cepat standar', id: `${p}testbutton 1` },
                                                    { title: '2. Mixed CTA (URL+Copy)', description: 'Gabungan tombol URL, Copy, & Reply', id: `${p}testbutton 2` },
                                                    { title: '3. Single Select List', description: 'Dropdown list multi-section', id: `${p}testbutton 3` },
                                                    { title: '4. Image Header Card', description: 'Kartu interaktif dengan header gambar', id: `${p}testbutton 4` },
                                                    { title: '5. Carousel 3 Slide', description: 'Kartu geser horizontal bergambar', id: `${p}testbutton 5` },
                                                    { title: '6. Legacy ButtonsMessage', description: 'Format buttonsMessage klasik', id: `${p}testbutton 6` },
                                                    { title: '7. Legacy ListMessage', description: 'Format listMessage klasik', id: `${p}testbutton 7` }
                                                ]
                                            }, {
                                                title: 'Baru ala @itsliaaa/baileys (8–14)',
                                                highlight_label: 'NEW',
                                                rows: [
                                                    { header: 'NEW', title: '8. Offer Coupon + Webview + Call', description: 'Kartu kupon promo + tombol Call, Copy, Webview', id: `${p}testbutton 8` },
                                                    { header: 'NEW', title: '9. Bottom Sheet Option List', description: 'Gabung semua tombol jadi 1 popup bottom sheet', id: `${p}testbutton 9` },
                                                    { header: 'NEW', title: '10. Native Flow + Audio Footer', description: 'Pemutar audio langsung di footer tombol', id: `${p}testbutton 10` },
                                                    { header: 'NEW', title: '11. Hydrated Template', description: 'Template klasik gambar + Quick + URL + Call', id: `${p}testbutton 11` },
                                                    { header: 'NEW', title: '12. Buttons + Native Flow Hybrid', description: 'ButtonsMessage gambar dicampur single_select', id: `${p}testbutton 12` },
                                                    { header: 'NEW', title: '13. Carousel Pro (Offer+Sheet)', description: '3 slide dengan kupon, webview, & bottom sheet', id: `${p}testbutton 13` },
                                                    { header: 'NEW', title: '14. Order & Payment Card', description: 'Kartu OrderMessage lengkap thumbnail & harga', id: `${p}testbutton 14` },
                                                    { header: 'HOT', title: '15. Nested Multi-Select Menu', description: 'Klik kategori langsung buka list cmd tanpa kirim', id: `${p}testbutton 15` }
                                                ]
                                            }]
                                        })
                                    },
                                    {
                                        name: 'quick_reply',
                                        buttonParamsJson: JSON.stringify({ display_text: '🏷️ Tes Offer (8)', id: `${p}testbutton 8` })
                                    },
                                    {
                                        name: 'quick_reply',
                                        buttonParamsJson: JSON.stringify({ display_text: '📂 Tes Nested Menu (15)', id: `${p}testbutton 15` })
                                    }
                                ]
                            })
                        })
                    }
                }
            }, { userJid: Dinz.user.id, quoted: m });

            await Dinz.relayMessage(m.chat, listMsg.message, { messageId: listMsg.key.id });
            return true;
        }

        await Dinz.sendMessage(m.chat, { react: { text: '🧪', key: m.key } }).catch(() => {});

        try {
            if (model === '1' || model === 'quick') {
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                header: proto.Message.InteractiveMessage.Header.create({
                                    title: 'Model 1: Quick Reply Buttons',
                                    hasMediaAttachment: false
                                }),
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Ini adalah contoh *Native Flow Quick Reply* (3 tombol klik cepat).'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 1 • Quick Reply' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    buttons: [
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏓 Tes Ping', id: `${p}ping` }) },
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏠 Menu Utama', id: `${p}menu` }) },
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🧪 Pilih Model Lain', id: `${p}testbutton` }) }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '2' || model === 'mixed' || model === 'cta') {
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                header: proto.Message.InteractiveMessage.Header.create({
                                    title: 'Model 2: Mixed CTA Buttons',
                                    hasMediaAttachment: false
                                }),
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Gabungan tombol *CTA URL*, *CTA Copy Code*, dan *Quick Reply* dalam satu kartu.'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 2 • Mixed CTA' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    buttons: [
                                        { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: '🌐 Buka GitHub Repo', url: 'https://github.com/dinzid04/HuTao-MD', merchant_url: 'https://github.com/dinzid04/HuTao-MD' }) },
                                        { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: '📋 Salin Kode Promo', copy_code: 'HUTAO-MD-2026' }) },
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '✅ Kembali ke Menu Tes', id: `${p}testbutton` }) }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '3' || model === 'select' || model === 'dropdown') {
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Model 3: *Single Select Dropdown* dengan multi-section dan highlight label.'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 3 • Single Select' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    buttons: [
                                        {
                                            name: 'single_select',
                                            buttonParamsJson: JSON.stringify({
                                                title: '📂 Buka Daftar Pilihan',
                                                sections: [
                                                    {
                                                        title: 'Bagian Utama',
                                                        highlight_label: 'Populer',
                                                        rows: [
                                                            { header: 'BOT', title: 'Cek Ping Server', description: 'Lihat latency & RAM server', id: `${p}ping` },
                                                            { header: 'MAKER', title: 'Spotify Wrapped', description: 'Buat kartu Wrapped custom', id: `${p}wrapped` }
                                                        ]
                                                    },
                                                    {
                                                        title: 'Bagian Hiburan',
                                                        rows: [
                                                            { title: 'Cek Jadwal Bioskop', description: 'Lihat film tayang per kota', id: `${p}bioskop` },
                                                            { title: 'Kembali ke Playground', description: 'Pilih model button lainnya', id: `${p}testbutton` }
                                                        ]
                                                    }
                                                ]
                                            })
                                        }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '4' || model === 'image' || model === 'card') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                header: proto.Message.InteractiveMessage.Header.create({
                                    title: 'Model 4: Image Header Card',
                                    hasMediaAttachment: true,
                                    imageMessage: media.imageMessage
                                }),
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Kartu interaktif dengan *Header Gambar* + tombol Quick Reply & URL.'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 4 • Image Card' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    buttons: [
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏓 Tes Ping', id: `${p}ping` }) },
                                        { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: '🔗 Kunjungi Web', url: 'https://nimedinz.my.id' }) }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '5' || model === 'carousel') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const makeSlide = (idx, title, desc, btnText, btnId) => ({
                    header: proto.Message.InteractiveMessage.Header.create({
                        title: `Slide ${idx}: ${title}`,
                        hasMediaAttachment: true,
                        imageMessage: media.imageMessage
                    }),
                    body: proto.Message.InteractiveMessage.Body.create({ text: desc }),
                    footer: proto.Message.InteractiveMessage.Footer.create({ text: `Kartu ${idx}/3 • Geser ke samping` }),
                    nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                        buttons: [
                            { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: btnText, id: btnId }) }
                        ]
                    })
                });

                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Model 5: *Carousel Cards* — geser ke kanan/kiri untuk melihat semua kartu!'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 5 • Carousel 3 Slide' }),
                                carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.create({
                                    cards: [
                                        makeSlide(1, 'Spotify Wrapped', 'Buat kartu Spotify Wrapped custom HD langsung dari WA.', '🎵 Buka Wrapped', `${p}wrapped`),
                                        makeSlide(2, 'Jadwal Bioskop', 'Cek film tayang & harga tiket bioskop se-Indonesia.', '🎬 Buka Bioskop', `${p}bioskop`),
                                        makeSlide(3, 'Toko Nokos OTP', 'Beli nomor OTP otomatis dengan saldo profilenokos.', '📱 Buka Nokos', `${p}nokos`)
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '6' || model === 'legacy' || model === 'buttons') {
                await Dinz.sendMessage(m.chat, {
                    text: 'Model 6: *Legacy buttonsMessage* (format tombol klasik WhatsApp).',
                    footer: 'Model 6 • Legacy Buttons',
                    buttons: [
                        { buttonId: `${p}ping`, buttonText: { displayText: '🏓 Ping' }, type: 1 },
                        { buttonId: `${p}menu`, buttonText: { displayText: '🏠 Menu' }, type: 1 },
                        { buttonId: `${p}testbutton`, buttonText: { displayText: '🧪 Playground' }, type: 1 }
                    ],
                    headerType: 1
                }, { quoted: m });
                return true;
            }

            if (model === '7' || model === 'list') {
                await Dinz.sendMessage(m.chat, {
                    text: 'Model 7: *Legacy listMessage* (format list menu klasik WhatsApp).',
                    footer: 'Model 7 • Legacy List',
                    title: 'Demo Legacy ListMessage',
                    buttonText: '📋 Buka List',
                    sections: [
                        {
                            title: 'Menu Uji Coba',
                            rows: [
                                { title: 'Tes Ping', rowId: `${p}ping`, description: 'Cek status server' },
                                { title: 'Kembali ke Playground', rowId: `${p}testbutton`, description: 'Pilih model button lain' }
                            ]
                        }
                    ]
                }, { quoted: m });
                return true;
            }

            if (model === '8' || model === 'offer' || model === 'coupon') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                header: proto.Message.InteractiveMessage.Header.create({
                                    title: 'Model 8: Offer Coupon + Webview + Call',
                                    hasMediaAttachment: true,
                                    imageMessage: media.imageMessage
                                }),
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Model baru ala *@itsliaaa/baileys*: banner *Limited Time Offer* (kupon promo), tombol *CTA Call*, *Copy Code*, *Webview URL*, dan *Quick Reply*!'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 8 • Offer & Full CTA' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    messageParamsJson: JSON.stringify({
                                        limited_time_offer: {
                                            text: '🏷️ Promo Kupon HuTao-MD!',
                                            url: 'https://github.com/dinzid04/HuTao-MD',
                                            copy_code: 'HUTAO-2026',
                                            expiration_time: Date.now() + 3600 * 1000
                                        }
                                    }),
                                    buttons: [
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👋🏻 Greeting', id: `${p}ping` }) },
                                        { name: 'cta_call', buttonParamsJson: JSON.stringify({ display_text: '📞 Call Owner', phone_number: String(global.owner || '628123456789').replace(/[^0-9]/g, '') }) },
                                        { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: '📋 Copy Kupon', copy_code: 'HUTAO-2026' }) },
                                        { name: 'open_webview', buttonParamsJson: JSON.stringify({ title: '🌐 Buka Webview', link: { in_app_webview: true, url: 'https://nimedinz.my.id' } }) }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '9' || model === 'sheet' || model === 'bottomsheet') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                header: proto.Message.InteractiveMessage.Header.create({
                                    title: 'Model 9: Bottom Sheet Option List',
                                    hasMediaAttachment: true,
                                    imageMessage: media.imageMessage
                                }),
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Model baru ala *@itsliaaa/baileys* (`optionText` / `bottom_sheet`): semua tombol Native Flow dibungkus rapi ke dalam 1 tombol popup *Bottom Sheet*!'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 9 • Bottom Sheet' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    messageParamsJson: JSON.stringify({
                                        bottom_sheet: {
                                            in_thread_buttons_limit: 1,
                                            divider_indices: [1, 2, 3, 4],
                                            list_title: '📄 Pilih Opsi HuTao-MD',
                                            button_title: '👉🏻 Select Options'
                                        }
                                    }),
                                    buttons: [
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏓 Cek Ping Server', id: `${p}ping` }) },
                                        { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: '📋 Salin Kode Promo', copy_code: 'HUTAO-SHEET' }) },
                                        { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: '🌐 Kunjungi Website', url: 'https://nimedinz.my.id', merchant_url: 'https://nimedinz.my.id' }) },
                                        { name: 'cta_call', buttonParamsJson: JSON.stringify({ display_text: '📞 Telepon Owner', phone_number: String(global.owner || '628123456789').replace(/[^0-9]/g, '') }) }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '10' || model === 'audio' || model === 'audiofooter') {
                const audioPath = findLocalAudioSample();
                if (!audioPath) {
                    return Reply('❌ Tidak menemukan file audio sampel (`assets/media/menu.mp3` / `menu.ogg`) untuk demo Audio Footer.');
                }
                const audioBuf = fs.readFileSync(audioPath);
                const mime = audioPath.endsWith('.ogg') ? 'audio/ogg; codecs=opus' : 'audio/mpeg';
                const audioMedia = await prepareWAMessageMedia({ audio: audioBuf, mimetype: mime }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Model 10: *Native Flow + Audio di Footer* ala `@itsliaaa/baileys`!\nPemutar audio menempel langsung di bagian footer tombol.'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({
                                    text: '🔈 Audio Footer • HuTao-MD',
                                    hasMediaAttachment: true,
                                    audioMessage: audioMedia.audioMessage
                                }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    buttons: [
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '👍🏻 Keren, Lanjut', id: `${p}testbutton` }) },
                                        { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🏓 Tes Ping', id: `${p}ping` }) }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '11' || model === 'template' || model === 'hydrated') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    templateMessage: {
                        hydratedTemplate: {
                            imageMessage: media.imageMessage,
                            hydratedTitleText: 'Model 11: Hydrated Template',
                            hydratedContentText: 'Demo *Hydrated Template Message* ala `@itsliaaa/baileys` dengan Header Gambar + Quick Reply + URL + Call Button!',
                            hydratedFooterText: 'Model 11 • Hydrated Template',
                            hydratedButtons: [
                                { index: 1, quickReplyButton: { displayText: '👉🏻 Tap Here (Ping)', id: `${p}ping` } },
                                { index: 2, urlButton: { displayText: '🌐 Buka GitHub', url: 'https://github.com/dinzid04/HuTao-MD' } },
                                { index: 3, callButton: { displayText: '📞 Hubungi Owner', phoneNumber: String(global.owner || '628123456789').replace(/[^0-9]/g, '') } }
                            ]
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '12' || model === 'hybrid' || model === 'buttonflow') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    buttonsMessage: {
                        imageMessage: media.imageMessage,
                        contentText: 'Model 12: *Buttons + Native Flow Hybrid* ala `@itsliaaa/baileys` — menggabungkan tombol klasik (`type: 1`) dengan dropdown `single_select` (`type: 4`)!',
                        footerText: 'Model 12 • Hybrid Buttons',
                        headerType: 4,
                        buttons: [
                            { buttonId: `${p}ping`, buttonText: { displayText: '👋🏻 Tes Ping' }, type: 1 },
                            {
                                buttonId: 'native_select',
                                buttonText: { displayText: '📋 Select' },
                                type: 4,
                                nativeFlowInfo: {
                                    name: 'single_select',
                                    paramsJson: JSON.stringify({
                                        title: '📋 Pilih Menu Hybrid',
                                        sections: [
                                            {
                                                title: '✨ Section 1',
                                                rows: [
                                                    { header: 'BOT', title: '🏠 Menu Utama', description: 'Buka daftar fitur bot', id: `${p}menu` }
                                                ]
                                            },
                                            {
                                                title: '✨ Section 2',
                                                highlight_label: '🔥 Popular',
                                                rows: [
                                                    { header: 'PLAYGROUND', title: '🧪 Kembali ke Testbutton', description: 'Pilih model 1–14', id: `${p}testbutton` }
                                                ]
                                            }
                                        ]
                                    })
                                }
                            }
                        ]
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '13' || model === 'carouselpro' || model === 'carousel2') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text: 'Model 13: *Carousel Pro* ala `@itsliaaa/baileys` — Slide 1 (Webview), Slide 2 (Offer Kupon), Slide 3 (Offer + Bottom Sheet)!'
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 13 • Carousel Pro' }),
                                carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.create({
                                    cards: [
                                        {
                                            header: proto.Message.InteractiveMessage.Header.create({
                                                title: 'Slide 1: In-App Webview',
                                                hasMediaAttachment: true,
                                                imageMessage: media.imageMessage
                                            }),
                                            body: proto.Message.InteractiveMessage.Body.create({ text: 'Buka halaman web langsung di dalam WhatsApp Webview.' }),
                                            footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Slide 1/3 • Webview' }),
                                            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                                buttons: [
                                                    { name: 'open_webview', buttonParamsJson: JSON.stringify({ title: '🌐 Buka Webview', link: { in_app_webview: true, url: 'https://nimedinz.my.id' } }) }
                                                ]
                                            })
                                        },
                                        {
                                            header: proto.Message.InteractiveMessage.Header.create({
                                                title: 'Slide 2: Kupon Offer',
                                                hasMediaAttachment: true,
                                                imageMessage: media.imageMessage
                                            }),
                                            body: proto.Message.InteractiveMessage.Body.create({ text: 'Kartu geser dengan banner *Limited Time Offer* bawaan WA.' }),
                                            footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Slide 2/3 • Offer Coupon' }),
                                            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                                messageParamsJson: JSON.stringify({
                                                    limited_time_offer: {
                                                        text: '🏷️ Kupon Diskon 50%!',
                                                        url: 'https://nimedinz.my.id',
                                                        copy_code: 'PROMO50',
                                                        expiration_time: Date.now() + 3600 * 1000
                                                    }
                                                }),
                                                buttons: [
                                                    { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: '🔗 Klaim Sekarang', url: 'https://nimedinz.my.id' }) }
                                                ]
                                            })
                                        },
                                        {
                                            header: proto.Message.InteractiveMessage.Header.create({
                                                title: 'Slide 3: Offer + Bottom Sheet',
                                                hasMediaAttachment: true,
                                                imageMessage: media.imageMessage
                                            }),
                                            body: proto.Message.InteractiveMessage.Body.create({ text: 'Kombinasi kupon promo + popup *Bottom Sheet* di dalam slide carousel!' }),
                                            footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Slide 3/3 • Combo' }),
                                            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                                messageParamsJson: JSON.stringify({
                                                    limited_time_offer: {
                                                        text: '🏷️ Bonus Member!',
                                                        url: 'https://github.com/dinzid04/HuTao-MD',
                                                        copy_code: 'HUTAO-VIP',
                                                        expiration_time: Date.now() + 3600 * 1000
                                                    },
                                                    bottom_sheet: {
                                                        in_thread_buttons_limit: 1,
                                                        divider_indices: [1, 2],
                                                        list_title: '👉🏻 Pilih Aksi',
                                                        button_title: '👉🏻 Select Options'
                                                    }
                                                }),
                                                buttons: [
                                                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🛒 Lihat Nokos', id: `${p}nokos` }) },
                                                    { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: '🌐 GitHub Repo', url: 'https://github.com/dinzid04/HuTao-MD' }) }
                                                ]
                                            })
                                        }
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '14' || model === 'order' || model === 'payment') {
                const axios = require('axios');
                let thumbBuf = Buffer.alloc(0);
                try {
                    const r = await axios.get(SAMPLE_IMG, { responseType: 'arraybuffer', timeout: 12000 });
                    thumbBuf = Buffer.from(r.data);
                } catch (_) {}

                const msg = generateWAMessageFromContent(m.chat, {
                    orderMessage: {
                        orderId: `ORD-${Date.now().toString().slice(-6)}`,
                        thumbnail: thumbBuf,
                        itemCount: 1,
                        status: 1,
                        surface: 1,
                        message: 'Model 14: *Order Message Card* ala `@itsliaaa/baileys`!\nCocok untuk tampilan invoice/pesanan store di WhatsApp.',
                        orderTitle: '🛍️ Order Demo HuTao-MD',
                        sellerJid: Dinz.user.id,
                        token: 'demo-order-token',
                        totalAmount1000: 25000000,
                        totalCurrencyCode: 'IDR'
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            if (model === '15' || model === 'nested' || model === 'multimenu' || model === 'cascade') {
                const media = await prepareWAMessageMedia({ image: { url: SAMPLE_IMG } }, { upload: Dinz.waUploadToServer });
                const makeCategorySelect = (catTitle, secTitle, rows) => ({
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({
                        title: catTitle,
                        sections: [{
                            title: secTitle,
                            rows
                        }]
                    })
                });

                const msg = generateWAMessageFromContent(m.chat, {
                    viewOnceMessage: {
                        message: {
                            interactiveMessage: proto.Message.InteractiveMessage.create({
                                header: proto.Message.InteractiveMessage.Header.create({
                                    title: 'Model 15: Nested Multi-Select Menu',
                                    hasMediaAttachment: true,
                                    imageMessage: media.imageMessage
                                }),
                                body: proto.Message.InteractiveMessage.Body.create({
                                    text:
                                        `\`📂 NESTED BOTTOM SHEET + MULTI SINGLE SELECT\`\n\n` +
                                        `Klik tombol *Buka Kategori Menu* di bawah → pilih kategori (misal *AI* / *Musik*) → daftar command langsung terbuka di dalam popup tanpa perlu klik kirim!`
                                }),
                                footer: proto.Message.InteractiveMessage.Footer.create({ text: 'Model 15 • Nested Category → Command' }),
                                nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                    messageParamsJson: JSON.stringify({
                                        bottom_sheet: {
                                            in_thread_buttons_limit: 1,
                                            divider_indices: [1, 2, 3, 4],
                                            list_title: '📂 Pilih Kategori Menu',
                                            button_title: '📂 Buka Kategori Menu'
                                        }
                                    }),
                                    buttons: [
                                        makeCategorySelect('🤖 Menu AI', 'Daftar Command AI', [
                                            { header: 'AI', title: 'Chat AI / Gemini', description: 'Tanya jawab dengan AI', id: `${p}ai halo` },
                                            { header: 'AI', title: 'Auto AI Chat', description: 'Aktifkan/cek status Auto AI', id: `${p}autoai` },
                                            { header: 'AI', title: 'HD / Remini Foto', description: 'Perjelas kualitas gambar jadi HD', id: `${p}hd` }
                                        ]),
                                        makeCategorySelect('🎵 Menu Musik & Lirik', 'Daftar Command Musik', [
                                            { header: 'SPOTIFY', title: 'Spotify Wrapped', description: 'Buat kartu Spotify Wrapped custom', id: `${p}wrapped` },
                                            { header: 'LYRIC', title: 'Spotify Lyric Card', description: 'Buat kartu lirik estetik', id: `${p}lirikcard` },
                                            { header: 'VIDEO', title: 'Spotify Lyric Video', description: 'Video lirik animasi tersinkron', id: `${p}lirikvid` },
                                            { header: '60FPS', title: 'Coding Lyric Video', description: 'Video lirik style coding 60FPS', id: `${p}lirikcode` }
                                        ]),
                                        makeCategorySelect('🎬 Hiburan & Info', 'Daftar Command Info', [
                                            { header: 'FILM', title: 'Jadwal Bioskop', description: 'Cek film tayang se-Indonesia', id: `${p}bioskop` },
                                            { header: 'SERVER', title: 'Cek Ping Bot', description: 'Lihat kecepatan & status server', id: `${p}ping` },
                                            { header: 'CASE', title: 'Info Struktur Case', description: 'Lihat command berbasis case', id: `${p}caseinfo` }
                                        ]),
                                        makeCategorySelect('🛠️ Tools & Grup', 'Daftar Command Tools', [
                                            { header: 'TEMA', title: 'Set Tema Chat', description: 'Ubah warna & wallpaper chat WA', id: `${p}settema` },
                                            { header: 'CHANNEL', title: 'React Channel', description: 'Kirim reaksi ke postingan saluran', id: `${p}rch` },
                                            { header: 'GRUP', title: 'Anti Stiker Sound', description: 'Kelola blacklist stiker bersuara', id: `${p}ass` }
                                        ]),
                                        makeCategorySelect('🛒 Store & Panel', 'Daftar Command Store', [
                                            { header: 'NOKOS', title: 'Beli Nomor OTP', description: 'Layanan nomor virtual otomatis', id: `${p}nokos` },
                                            { header: 'SALDO', title: 'Profil & Saldo Nokos', description: 'Cek saldo dan riwayat transaksi', id: `${p}profilenokos` },
                                            { header: 'DEPO', title: 'Deposit Saldo Nokos', description: 'Isi saldo QRIS otomatis', id: `${p}deponokos` }
                                        ])
                                    ]
                                })
                            })
                        }
                    }
                }, { userJid: Dinz.user.id, quoted: m });
                await Dinz.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
                return true;
            }

            return Reply(`❌ Model \`${model}\` tidak dikenal. Ketik \`${p}testbutton\` untuk melihat daftar model 1–15.`);
        } catch (err) {
            console.error('[testbutton]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengirim model button ${model}:\n> ${err?.message || err}`);
        }
    }
};

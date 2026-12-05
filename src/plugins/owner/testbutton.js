const { generateWAMessageFromContent, prepareWAMessageMedia, proto } = require('@whiskeysockets/baileys');

const SAMPLE_IMG = 'https://files.catbox.moe/z913tc.jpg';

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
                                    `\`🧪 UJI COBA MODEL BUTTON WA\`\n\n` +
                                    `Pilih salah satu model button di bawah untuk menguji tampilannya di WhatsApp (Android/iOS/Web):\n\n` +
                                    `> 1. \`${p}testbutton 1\` — Native Flow Quick Reply\n` +
                                    `> 2. \`${p}testbutton 2\` — Mixed CTA (URL + Copy + Quick Reply)\n` +
                                    `> 3. \`${p}testbutton 3\` — Single Select Dropdown List\n` +
                                    `> 4. \`${p}testbutton 4\` — Interactive Card + Header Gambar\n` +
                                    `> 5. \`${p}testbutton 5\` — Carousel Cards (3 Slide Geser)\n` +
                                    `> 6. \`${p}testbutton 6\` — Legacy ButtonsMessage\n` +
                                    `> 7. \`${p}testbutton 7\` — Legacy ListMessage`
                            }),
                            footer: proto.Message.InteractiveMessage.Footer.create({
                                text: 'HuTao-MD • Button Playground'
                            }),
                            nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                buttons: [
                                    {
                                        name: 'single_select',
                                        buttonParamsJson: JSON.stringify({
                                            title: '🧪 Pilih Model Button (1-7)',
                                            sections: [{
                                                title: 'Native Flow & Interactive',
                                                rows: [
                                                    { title: '1. Quick Reply', description: 'Tombol klik cepat standar', id: `${p}testbutton 1` },
                                                    { title: '2. Mixed CTA (URL+Copy)', description: 'Gabungan tombol URL, Copy, & Reply', id: `${p}testbutton 2` },
                                                    { title: '3. Single Select List', description: 'Dropdown list multi-section', id: `${p}testbutton 3` },
                                                    { title: '4. Image Header Card', description: 'Kartu interaktif dengan header gambar', id: `${p}testbutton 4` },
                                                    { title: '5. Carousel 3 Slide', description: 'Kartu geser horizontal bergambar', id: `${p}testbutton 5` }
                                                ]
                                            }, {
                                                title: 'Legacy Format',
                                                rows: [
                                                    { title: '6. Legacy ButtonsMessage', description: 'Format buttonsMessage klasik', id: `${p}testbutton 6` },
                                                    { title: '7. Legacy ListMessage', description: 'Format listMessage klasik', id: `${p}testbutton 7` }
                                                ]
                                            }]
                                        })
                                    },
                                    {
                                        name: 'quick_reply',
                                        buttonParamsJson: JSON.stringify({ display_text: '🎠 Tes Carousel', id: `${p}testbutton 5` })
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
                                    text: 'Gabungan tombol *CTA URL*, *CTA Copy Code*, *CTA Call*, dan *Quick Reply* dalam satu kartu.'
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

            return Reply(`❌ Model \`${model}\` tidak dikenal. Ketik \`${p}testbutton\` untuk melihat daftar model 1–7.`);
        } catch (err) {
            console.error('[testbutton]', err?.message || err);
            await Dinz.sendMessage(m.chat, { react: { text: '❌', key: m.key } }).catch(() => {});
            return Reply(`❌ Gagal mengirim model button ${model}:\n> ${err?.message || err}`);
        }
    }
};

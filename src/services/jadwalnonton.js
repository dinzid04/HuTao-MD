const axios = require('axios');
const cheerio = require('cheerio');

const BASE_URL = 'https://jadwalnonton.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const cache = {
    cities: { data: null, ts: 0 },
    nowPlaying: { data: null, ts: 0 }
};

async function fetchHtml(url) {
    const res = await axios.get(url, {
        timeout: 20000,
        headers: { 'User-Agent': UA, 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' }
    });
    return String(res.data || '');
}

async function getCities(force = false) {
    if (!force && cache.cities.data && Date.now() - cache.cities.ts < 6 * 60 * 60 * 1000) {
        return cache.cities.data;
    }
    const html = await fetchHtml(`${BASE_URL}/bioskop/`);
    const $ = cheerio.load(html);
    const seen = new Set();
    const list = [];

    $('a[href*="/bioskop/di-"]').each((_, el) => {
        const href = String($(el).attr('href') || '').trim();
        const m = href.match(/\/bioskop\/di-([a-z0-9-]+)\/?$/i);
        if (!m) return;
        const slug = m[1].toLowerCase();
        if (seen.has(slug)) return;
        seen.add(slug);
        const name = $(el).text().replace(/\s+/g, ' ').trim();
        if (!name) return;
        list.push({ slug, name, url: `${BASE_URL}/bioskop/di-${slug}/` });
    });

    list.sort((a, b) => a.name.localeCompare(b.name));
    cache.cities = { data: list, ts: Date.now() };
    return list;
}

async function findCity(query) {
    const q = String(query || '').toLowerCase().replace(/^di-/, '').trim();
    if (!q) return null;
    const cities = await getCities();
    return (
        cities.find((c) => c.slug === q || c.name.toLowerCase() === q) ||
        cities.find((c) => c.slug.includes(q) || c.name.toLowerCase().includes(q)) ||
        null
    );
}

async function getTheatersByCity(citySlug, page = 1) {
    const slug = String(citySlug || 'jakarta').toLowerCase().replace(/^di-/, '').trim();
    const pg = Math.max(1, Number(page) || 1);
    const url = pg > 1 ? `${BASE_URL}/bioskop/di-${slug}/?page=${pg}` : `${BASE_URL}/bioskop/di-${slug}/`;
    const html = await fetchHtml(url);
    const $ = cheerio.load(html);

    const theaters = [];
    const seen = new Set();

    $(`a[href*="/bioskop/di-${slug}/"][href$=".html"]`).each((_, el) => {
        const href = String($(el).attr('href') || '').trim();
        if (!href || seen.has(href)) return;
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (!text || /lihat jadwal/i.test(text)) return;
        seen.add(href);
        const itemBox = $(el).closest('.item, .rowl, li, div');
        const address = itemBox.find('p').first().text().replace(/\s+/g, ' ').trim() || '';
        const relPath = href.replace(/^https?:\/\/(?:www\.)?jadwalnonton\.com/i, '');
        theaters.push({
            name: text,
            address: address.slice(0, 80),
            url: href.startsWith('http') ? href : `${BASE_URL}${href}`,
            relPath
        });
    });

    if (!theaters.length) {
        $(`a[href*="/bioskop/di-${slug}/"][href$=".html"]`).each((_, el) => {
            const href = String($(el).attr('href') || '').trim();
            if (!href || seen.has(href)) return;
            seen.add(href);
            const relPath = href.replace(/^https?:\/\/(?:www\.)?jadwalnonton\.com/i, '');
            const prettyName = relPath.split('/').pop().replace(/\.html$/i, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
            theaters.push({
                name: prettyName,
                address: '',
                url: href.startsWith('http') ? href : `${BASE_URL}${href}`,
                relPath
            });
        });
    }

    const hasNext = Boolean($('a').filter((_, el) => /next/i.test($(el).text())).length);
    return { citySlug: slug, page: pg, hasNext, theaters };
}

async function getTheaterSchedule(urlOrRelPath) {
    const fullUrl = String(urlOrRelPath || '').startsWith('http')
        ? String(urlOrRelPath).trim()
        : `${BASE_URL}${String(urlOrRelPath || '').startsWith('/') ? '' : '/'}${String(urlOrRelPath || '').trim()}`;

    const html = await fetchHtml(fullUrl);
    const $ = cheerio.load(html);

    const theaterName = $('h1').first().text().replace(/\s+/g, ' ').trim() || 'Bioskop';
    const movies = [];

    $('.thealist .item').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h2 a').first().text().replace(/\s+/g, ' ').trim();
        if (!title) return;
        const poster = $el.find('img.poster').first().attr('src') || null;
        const rating = $el.find('span.rating').first().text().replace(/\s+/g, ' ').trim() || '';
        const infoText = $el.find('.sched_desc p').first().text().replace(/\s+/g, ' ').trim() || '';

        const schedules = [];
        $el.find('ul.usch').each((__, ul) => {
            const $ul = $(ul);
            const studio = $ul.prevAll('span.showgroup').first().text().replace(/\s+/g, ' ').trim() || 'Reguler 2D';
            const price = $ul.prevAll('span.htm').first().text().replace(/\s+/g, ' ').replace(/^Tiket\s*/i, '').trim() || '-';
            const times = [];
            $ul.find('li').each((___, li) => {
                const t = $(li).text().replace(/\s+/g, ' ').trim();
                if (/^\d{1,2}:\d{2}/.test(t)) times.push(t);
            });
            if (times.length) {
                schedules.push({ studio, price, times });
            }
        });

        movies.push({
            title,
            poster,
            rating,
            info: infoText,
            schedules
        });
    });

    return { theaterName, url: fullUrl, movies };
}

async function getNowPlaying(force = false) {
    if (!force && cache.nowPlaying.data && Date.now() - cache.nowPlaying.ts < 30 * 60 * 1000) {
        return cache.nowPlaying.data;
    }
    const html = await fetchHtml(`${BASE_URL}/now-playing/`);
    const $ = cheerio.load(html);
    const list = [];

    $('.mvlist .item.movie').each((_, el) => {
        const $el = $(el);
        const title = $el.find('h2 a').first().text().replace(/\s+/g, ' ').trim();
        if (!title) return;
        const poster = $el.find('img.poster').first().attr('src') || null;
        const href = $el.find('h2 a').first().attr('href') || '';
        const kets = [];
        $el.find('span.moket').each((__, sp) => {
            const t = $(sp).text().replace(/\s+/g, ' ').trim();
            if (t && !/playing at/i.test(t)) kets.push(t);
        });
        list.push({
            title,
            poster,
            genre: kets[0] || '-',
            duration: kets[1] || '-',
            url: href
        });
    });

    cache.nowPlaying = { data: list, ts: Date.now() };
    return list;
}

module.exports = {
    getCities,
    findCity,
    getTheatersByCity,
    getTheaterSchedule,
    getNowPlaying
};

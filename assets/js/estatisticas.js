/* ============================================================
   AULOO — "ESTATÍSTICAS" DO MEU ATELIÊ  (v4 · painel por seções)
   Arquivo: assets/js/estatisticas.js  (carregar no fim do <body> do atelie.html)

   - Injeta a aba "Estatísticas" ao lado de Publicações / Vídeos / Redação.
   - Ao abrir, ocupa a área inteira (como a Redação) e mostra um painel com
     um MENU de seções, para a tela nunca ficar sobrecarregada:
       Visão geral · Público · Conteúdo · Horários
   - Dados vêm da função estatisticas_atelie (supabase-social.sql); só o dono vê.
   - Ao vivo: atualiza sozinho a cada 20 s.  "CSV" exporta os números dia a dia.
   - O botão "Voltar" da navbar (o mesmo da Redação) devolve ao canal.
   - O CSS (assets/css/estatisticas.css) é carregado por este script.
   ============================================================ */
(function () {
    'use strict';

    if (window.AulooEstatisticas) return;

    const INTERVALO = 20000;
    const PERIODOS = [[7, '7 dias'], [30, '30 dias'], [90, '90 dias'], [365, '1 ano']];
    const SERIES = [
        { k: 'visualizacoes',    nome: 'Visualizações',    cor: 'var(--est-s1)' },
        { k: 'curtidas',         nome: 'Curtidas',         cor: 'var(--est-s2)' },
        { k: 'descurtidas',      nome: 'Não gostei',       cor: 'var(--est-s3)' },
        { k: 'comentarios',      nome: 'Comentários',      cor: 'var(--est-s4)' },
        { k: 'novos_seguidores', nome: 'Novos seguidores', cor: 'var(--est-s5)' }
    ];
    const SECOES = [
        ['visao', 'Visão geral'], ['publico', 'Público'], ['conteudo', 'Conteúdo'],
        ['horarios', 'Horários']
    ];
    const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
    const DIAS_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const reduzMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const script = document.currentScript;

    const est = {
        dias: 30,
        dados: null,
        id: null,
        ativo: false,
        carregando: false,
        timer: null,
        atualizadoEm: null,
        secao: 'visao',
        animaPainel: true,
        series: { visualizacoes: true, curtidas: true, descurtidas: false, comentarios: true, novos_seguidores: false }
    };
    const ui = {};

    /* ---------- utilidades ---------- */

    function el(tag, cls, txt) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }
    function $(id) { return document.getElementById(id); }
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function num(v) { return Number(v) || 0; }
    function fmt(v) { return num(v).toLocaleString('pt-BR'); }
    function dec(v, casas) {
        casas = casas == null ? 1 : casas;
        return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
    }
    function pct1(v) { return dec(v, 1) + '%'; }
    function pct0(v) { return Math.round(v).toLocaleString('pt-BR') + '%'; }
    function hh(i) { return String(i).padStart(2, '0') + 'h'; }
    function dataBr(iso) { const p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1]; }
    function dataLonga(iso) { const p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
    function dataCompleta(iso) {
        try { return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }); }
        catch (_) { return ''; }
    }
    function classeVar(n, inverso) {
        if (!n) return 'est-neu';
        return ((n > 0) !== !!inverso) ? 'est-pos' : 'est-neg';
    }

    function atelieId() {
        try {
            const u = new URL(location.href).searchParams.get('id');
            if (u) return u;
        } catch (_) { /* segue */ }
        try { return localStorage.getItem('auloo:atelieAtivo'); } catch (_) { return null; }
    }

    function injetarCss() {
        if ($('estatisticas-css')) return;
        let href = 'assets/css/estatisticas.css';
        try {
            if (script && script.src) {
                const u = new URL('../css/estatisticas.css', script.src);
                u.search = new URL(script.src).search;
                href = u.href;
            }
        } catch (_) { /* caminho padrão */ }
        const l = document.createElement('link');
        l.id = 'estatisticas-css';
        l.rel = 'stylesheet';
        l.href = href;
        document.head.appendChild(l);
    }

    function ehErroDeInstalacao(erro) {
        const m = String((erro && (erro.message || erro.details)) || '').toLowerCase();
        return erro && (erro.code === '42883' || erro.code === 'PGRST202' || m.indexOf('could not find the function') !== -1 || m.indexOf('does not exist') !== -1);
    }

    /* ---------- painel (dashboard) ---------- */

    /* largura útil do gráfico: acompanha a tela (evita texto minúsculo no celular) */
    function larguraGrafico() {
        const w = ui.painel && ui.painel.clientWidth ? ui.painel.clientWidth : 760;
        return Math.max(280, Math.min(900, Math.round(w - (w < 520 ? 52 : 72))));
    }

    function maximoLimpo(v) {
        if (v <= 5) return 5;
        const p = Math.pow(10, Math.floor(Math.log10(v)));
        const f = v / p;
        return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
    }

    /* curva suave (Catmull-Rom limitada, sem "estourar" abaixo de zero) */
    function curva(pts) {
        if (!pts.length) return '';
        let d = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
        for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
            const lo = Math.min(p1[1], p2[1]), hi = Math.max(p1[1], p2[1]);
            const c1x = p1[0] + (p2[0] - p0[0]) / 6, c2x = p2[0] - (p3[0] - p1[0]) / 6;
            const c1y = Math.max(lo, Math.min(hi, p1[1] + (p2[1] - p0[1]) / 6));
            const c2y = Math.max(lo, Math.min(hi, p2[1] - (p3[1] - p1[1]) / 6));
            d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
        }
        return d;
    }

    function vetor(lista, n, chave) {
        const v = new Array(n).fill(0);
        (lista || []).forEach(function (x, i) {
            const k = x[chave] != null ? num(x[chave]) : i;
            if (k >= 0 && k < n) v[k] = num(x.eventos);
        });
        return v;
    }

    function tip(html) { return ' data-tip="' + esc(html) + '"'; }
    function linhaTip(cor, nome, valor) {
        return '<span class="est-tip-l"><i style="background:' + cor + '"></i>' + esc(nome) + '<b>' + esc(valor) + '</b></span>';
    }

    function painelCab(titulo, sub, extra) {
        return '<header class="est-p-cab"><div><h3>' + esc(titulo) + '</h3>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>' + (extra || '') + '</header>';
    }

    function deltaHtml(at, an, inverso) {
        if (an === 0) return at > 0 ? '<span class="est-delta est-pos">novo</span>' : '<span class="est-delta est-neu">—</span>';
        const p = ((at - an) / an) * 100, zero = Math.abs(p) < 0.05;
        return '<span class="est-delta ' + (zero ? 'est-neu' : classeVar(p, inverso)) + '">' + (zero ? '0,0%' : (p > 0 ? '+' : '−') + pct1(Math.abs(p))) + '</span>';
    }

    function kpi(nome, per, inverso) {
        const at = num(per && per.atual), an = num(per && per.anterior);
        return '<div class="est-kpi"><span class="est-kpi-rot">' + esc(nome) + '</span>' +
            '<strong class="est-kpi-val" data-v="' + at + '">' + fmt(at) + '</strong>' +
            '<div class="est-kpi-rod">' + deltaHtml(at, an, inverso) + '<small>vs. ' + fmt(an) + ' no período anterior</small></div></div>';
    }

    /* linha fina contínua; preenchimento quase imperceptível só na primeira série.
       piso = o eixo não começa no zero (valores acumulados, como seguidores) */
    function graficoArea(id, serie, series, opc) {
        opc = opc || {};
        const n = serie.length;
        if (!n || !series.length) return '<p class="est-p-vazio">' + (n ? 'Escolha pelo menos uma métrica acima.' : 'Sem dados no período.') + '</p>';
        const W = opc.W || larguraGrafico(), H = opc.H || (W < 480 ? 230 : 300), L = W < 480 ? 38 : 46, R = 12, T = 14, B = 28;
        let hi = 1, lo = 0;
        series.forEach(function (s) { serie.forEach(function (d) { hi = Math.max(hi, num(d[s.k])); }); });
        if (opc.piso) {
            lo = Infinity;
            serie.forEach(function (d) { lo = Math.min(lo, num(d[series[0].k])); });
            if (hi === lo) hi = lo + 1;
            const pad = (hi - lo) * 0.18;
            lo = Math.max(0, Math.floor(lo - pad));
            hi = Math.ceil(hi + pad);
        } else {
            hi = maximoLimpo(hi);
        }
        const X = function (i) { return L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1)); };
        const Y = function (v) { return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };

        let s = '<svg class="est-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opc.rotulo || 'Gráfico') + '"><defs>' +
            '<linearGradient id="est-ga-' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="est-fill-a" style="stop-color:'+series[0].cor+'"/><stop offset="1" class="est-fill-b" style="stop-color:'+series[0].cor+'"/></linearGradient></defs>';
        for (let g = 0; g <= 4; g++) {
            const v = lo + ((hi - lo) / 4) * g, y = Y(v);
            s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" class="est-grade-h"/>' +
                '<text x="' + (L - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" class="est-eixo">' + fmt(Math.round(v)) + '</text>';
        }
        const passo = Math.max(1, Math.ceil(n / Math.max(3, Math.floor((W - L - R) / 64))));
        for (let i = 0; i < n; i += passo) {
            s += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle" class="est-eixo">' + dataBr(serie[i].dia) + '</text>';
        }
        series.forEach(function (sr, idx) {
            const pts = serie.map(function (d, i) { return [X(i), Y(num(d[sr.k]))]; });
            const c = curva(pts);
            if (idx === 0) {
                s += '<path class="est-area" d="' + c + ' L' + X(n - 1).toFixed(1) + ',' + Y(lo).toFixed(1) + ' L' + X(0).toFixed(1) + ',' + Y(lo).toFixed(1) + ' Z" fill="url(#est-ga-' + id + ')"/>';
            }
            s += '<path class="est-linha" d="' + c + '" fill="none" style="stroke:' + sr.cor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' +
                '' + '/>';
        });
        s += '<line class="est-guia" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '"/>';
        series.forEach(function (sr, idx) { s += '<circle class="est-ponto" data-s="' + idx + '" r="4" style="stroke:' + sr.cor + '"/>'; });
        const larg = n <= 1 ? W - L - R : (W - L - R) / (n - 1);
        serie.forEach(function (d, i) {
            const ys = series.map(function (sr) { return Y(num(d[sr.k])).toFixed(1); }).join(',');
            const t = '<b class="est-tip-t">' + esc(dataCompleta(d.dia + 'T12:00:00')) + '</b>' + series.map(function (sr) { return linhaTip(sr.cor, sr.nome, fmt(d[sr.k])); }).join('');
            s += '<rect class="est-hit" x="' + (X(i) - larg / 2).toFixed(1) + '" y="0" width="' + larg.toFixed(1) + '" height="' + H + '" data-x="' + X(i).toFixed(1) + '" data-ys="' + ys + '"' + tip(t) + '/>';
        });
        return s + '</svg>';
    }

    /* barras sólidas e neutras; só a maior ganha a cor de destaque */
    function graficoBarras(id, itens, opc) {
        opc = opc || {};
        const W = opc.W || larguraGrafico(), H = opc.H || 250, L = 36, R = 8, T = 18, B = 28, n = itens.length;
        const max = Math.max.apply(null, itens.map(function (i) { return i.v; }).concat([1]));
        const topo = maximoLimpo(max);
        const slot = (W - L - R) / n, bw = Math.min(opc.largMax || 40, slot * 0.64);
        const Y = function (v) { return T + (H - T - B) * (1 - v / topo); };
        let s = '<svg class="est-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opc.rotulo || 'Barras') + '">';
        for (let g = 0; g <= 4; g++) {
            const v = (topo / 4) * g, y = Y(v);
            s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" class="est-grade-h"/>' +
                '<text x="' + (L - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" class="est-eixo">' + fmt(Math.round(v)) + '</text>';
        }
        itens.forEach(function (it, i) {
            const cx = L + slot * i + slot / 2, y = Y(it.v), h = Math.max(it.v > 0 ? 2 : 0, H - B - y);
            const topoBarra = it.v > 0 && it.v === max;
            s += '<rect class="est-bar' + (topoBarra ? ' est-bar-max' : '') + '" x="' + (cx - bw / 2).toFixed(1) + '" y="' + (H - B - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(3, bw / 2).toFixed(1) + '"/>';
            if (i % (opc.passoRot || 1) === 0) s += '<text x="' + cx.toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle" class="est-eixo">' + esc(it.rot) + '</text>';
            if (opc.valores && it.v > 0) s += '<text x="' + cx.toFixed(1) + '" y="' + (y - 6).toFixed(1) + '" text-anchor="middle" class="est-eixo est-eixo-v">' + fmt(it.v) + '</text>';
        });
        itens.forEach(function (it, i) {
            s += '<rect class="est-hit-b" x="' + (L + slot * i).toFixed(1) + '" y="0" width="' + slot.toFixed(1) + '" height="' + H + '"' + tip(it.tip) + '/>';
        });
        return s + '</svg>';
    }

    function progresso(rot, pct, sub) {
        const p = pct == null ? 0 : Math.max(0, Math.min(100, pct));
        return '<div class="est-prog"><div class="est-prog-cab"><span>' + esc(rot) + '</span><b>' + (pct == null ? '—' : pct0(pct)) + '</b></div>' +
            '<div class="est-prog-trilho"><div class="est-prog-barra" style="width:' + p.toFixed(1) + '%"></div></div>' +
            (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
    }

    function pilulas(itens) {
        const max = Math.max.apply(null, itens.map(function (i) { return i.v; }).concat([1]));
        return '<div class="est-prog-lista">' + itens.map(function (i) {
            return '<div class="est-prog"><div class="est-prog-cab"><span>' + esc(i.rot) + '</span><b>' + fmt(i.v) + '</b></div>' +
                '<div class="est-prog-trilho"><div class="est-prog-barra' + (i.suave ? ' suave' : '') + '" style="width:' + Math.max(i.v > 0 ? 2 : 0, (i.v / max) * 100).toFixed(1) + '%"></div></div></div>';
        }).join('') + '</div>';
    }

    function mapaCalor(mapa, dias) {
        let max = 1;
        mapa.forEach(function (m) { (m.horas || []).forEach(function (v) { if (num(v) > max) max = num(v); }); });
        let h = '<div class="est-mapa"><span></span>';
        for (let i = 0; i < 24; i++) h += '<span class="est-mapa-h">' + (i % 3 === 0 ? hh(i) : '') + '</span>';
        mapa.forEach(function (m, di) {
            const dow = m.dow == null ? di : m.dow;
            h += '<span class="est-mapa-d">' + DIAS_CURTO[dow] + '</span>';
            for (let i = 0; i < 24; i++) {
                const v = num((m.horas || [])[i]);
                h += '<i class="est-mc" style="--a:' + (v / max).toFixed(3) + '"' + tip('<b class="est-tip-t">' + DIAS_SEMANA[dow] + ' · ' + hh(i) + '</b>' + linhaTip('var(--g-acento)', 'Interações', fmt(v))) + '></i>';
            }
        });
        return h + '</div><div class="est-legenda"><span>menos</span><i></i><span>mais movimento</span></div>';
    }

    function animarNumeros() {
        ui.painel.querySelectorAll('.est-kpi-val').forEach(function (e) {
            const alvo = num(e.dataset.v), ini = performance.now(), dur = 800;
            if (!alvo) return;
            (function passo(agora) {
                const k = Math.min(1, (agora - ini) / dur), v = alvo * (1 - Math.pow(1 - k, 3));
                e.textContent = fmt(Math.round(v));
                if (k < 1 && e.isConnected) requestAnimationFrame(passo);
                else e.textContent = fmt(alvo);
            })(ini);
        });
    }

    /* dica flutuante (qualquer elemento com data-tip) e marcador dos gráficos de área */
    function ligarPainel() {
        const painel = ui.painel;
        painel.addEventListener('click', function (e) {
            const c = e.target.closest('.est-chip');
            if (!c) return;
            est.series[c.dataset.serie] = !est.series[c.dataset.serie];
            if (SERIES.every(function (s) { return !est.series[s.k]; })) est.series[c.dataset.serie] = true;
            if (est.dados) desenharPainel();
        });
        painel.addEventListener('pointerover', function (e) {
            painel.querySelectorAll('.est-guia.on, .est-ponto.on').forEach(function (x) { x.classList.remove('on'); });
            const h = e.target.closest && e.target.closest('.est-hit');
            if (!h) return;
            const svg = h.ownerSVGElement, g = svg.querySelector('.est-guia');
            g.setAttribute('x1', h.dataset.x); g.setAttribute('x2', h.dataset.x); g.classList.add('on');
            h.dataset.ys.split(',').forEach(function (y, i) {
                const pt = svg.querySelector('.est-ponto[data-s="' + i + '"]');
                if (pt) { pt.setAttribute('cx', h.dataset.x); pt.setAttribute('cy', y); pt.classList.add('on'); }
            });
        });
        const mover = function (e) {
            const alvo = e.target.closest && e.target.closest('[data-tip]');
            if (!alvo) { ui.tip.classList.remove('on'); return; }
            if (ui.tip.dataset.de !== alvo.dataset.tip) { ui.tip.innerHTML = alvo.dataset.tip; ui.tip.dataset.de = alvo.dataset.tip; }
            ui.tip.classList.add('on');
            const r = ui.tela.getBoundingClientRect();
            let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
            x = Math.min(x, r.width - ui.tip.offsetWidth - 8);
            if (y + ui.tip.offsetHeight > r.height - 8) y = e.clientY - r.top - ui.tip.offsetHeight - 12;
            ui.tip.style.transform = 'translate(' + Math.max(8, x) + 'px,' + Math.max(8, y) + 'px)';
        };
        painel.addEventListener('pointermove', mover);
        painel.addEventListener('pointerdown', mover);
        painel.addEventListener('pointerleave', function () {
            ui.tip.classList.remove('on');
            painel.querySelectorAll('.est-guia.on, .est-ponto.on').forEach(function (x) { x.classList.remove('on'); });
        });
    }


    /* ---------- seções do painel ---------- */

    function contexto() {
        const d = est.dados, p = d.periodo || {}, serie = d.serie || [];
        const c = { d: d, t: d.totais || {}, serie: serie, dias: num(d.dias) || est.dias };
        c.col = function (k) { return serie.map(function (x) { return num(x[k]); }); };
        c.cor = function (k) { return SERIES.filter(function (s) { return s.k === k; })[0].cor; };
        c.per = function (k) { return p[k] || { atual: 0, anterior: 0 }; };
        c.cu = num(c.per('curtidas').atual); c.de = num(c.per('descurtidas').atual);
        c.co = num(c.per('comentarios').atual); c.vi = num(c.per('visualizacoes').atual);
        c.apr = c.cu + c.de > 0 ? (c.cu / (c.cu + c.de)) * 100 : null;
        c.eng = c.vi > 0 ? ((c.cu + c.co) / c.vi) * 100 : null;
        const ativos = serie.filter(function (x) { return num(x.visualizacoes) || num(x.curtidas) || num(x.comentarios); }).length;
        c.ativos = ativos;
        c.cons = serie.length ? (ativos / serie.length) * 100 : null;
        return c;
    }

    function secVisao(c) {
        let h = '<section class="est-kpis" aria-label="Indicadores do período">' +
            kpi('Visualizações', c.per('visualizacoes'), false) +
            kpi('Curtidas', c.per('curtidas'), false) +
            kpi('Não gostei', c.per('descurtidas'), true) +
            kpi('Comentários', c.per('comentarios'), false) +
            kpi('Novos seguidores', c.per('seguidores'), false) +
            kpi('Publicações', c.per('publicacoes'), false) + '</section>';

        const ativas = SERIES.filter(function (s) { return est.series[s.k]; });
        const chips = '<div class="est-chips">' + SERIES.map(function (s) {
            return '<button type="button" class="est-chip' + (est.series[s.k] ? ' ativo' : '') + '" data-serie="' + s.k + '" aria-pressed="' + !!est.series[s.k] + '"><i style="background:' + s.cor + '"></i>' + esc(s.nome) + '</button>';
        }).join('') + '</div>';
        h += '<section class="est-p s8">' + painelCab('Desempenho ao longo do tempo', 'Últimos ' + c.dias + ' dias', chips) +
            graficoArea('main', c.serie, ativas, { rotulo: 'Desempenho do canal ao longo do tempo' }) + '</section>';

        h += '<section class="est-p s4">' + painelCab('Saúde do canal', 'No período selecionado') +
            '<div class="est-prog-lista">' +
            progresso('Aprovação', c.apr, 'curtidas ÷ avaliações') +
            progresso('Engajamento', c.eng, '(curtidas + comentários) ÷ visualizações') +
            progresso('Constância', c.cons, c.ativos + ' de ' + c.serie.length + ' dias com movimento') +
            '</div></section>';
        return h;
    }

    function secPublico(c) {
        const sg = c.per('seguidores');
        let h = '<section class="est-p s8">' + painelCab('Seguidores', 'Crescimento acumulado',
            '<div class="est-p-num"><strong>' + fmt(c.t.seguidores) + '</strong>' + deltaHtml(num(sg.atual), num(sg.anterior), false) + '</div>') +
            graficoArea('seg', c.serie, [{ k: 'seguidores', nome: 'Seguidores', cor: 'var(--est-s1)' }], { piso: true, rotulo: 'Seguidores acumulados' }) + '</section>';
        h += '<section class="est-p s4">' + painelCab('Reações do público', 'No período selecionado') +
            progresso('Aprovação', c.apr, 'curtidas ÷ avaliações') +
            pilulas([
                { rot: 'Curtidas', v: c.cu },
                { rot: 'Não gostei', v: c.de, suave: true },
                { rot: 'Comentários', v: c.co, suave: true }
            ]) + '</section>';
        return h;
    }

    function secConteudo() {
        const posts = (est.dados.posts || []).slice().sort(function (a, b) { return num(b.visualizacoes) - num(a.visualizacoes); }).slice(0, 10);
        const mx = Math.max.apply(null, posts.map(function (x) { return num(x.visualizacoes); }).concat([1]));
        return '<section class="est-p s12">' + painelCab('Publicações em destaque', 'As mais lidas de todos os tempos · passe o mouse para ver os detalhes') +
            (posts.length ? '<ol class="est-top largo">' + posts.map(function (x, i) {
                const v = num(x.visualizacoes);
                const tt = '<b class="est-tip-t">' + esc(x.title || 'Sem título') + '</b>' + linhaTip('var(--est-s1)', 'Visualizações', fmt(v)) + linhaTip('var(--est-s2)', 'Curtidas', fmt(x.curtidas)) +
                    linhaTip('var(--est-s3)', 'Não gostei', fmt(x.descurtidas)) + linhaTip('var(--est-s4)', 'Comentários', fmt(x.comentarios));
                return '<li' + tip(tt) + '><em>' + (i + 1) + '</em><div><span>' + esc(x.title || 'Sem título') + '</span><div class="est-prog-trilho"><div class="est-prog-barra" style="width:' + Math.max(3, (v / mx) * 100).toFixed(1) + '%;opacity:' + (1 - i * 0.07).toFixed(2) + '"></div></div></div><b>' + fmt(v) + '</b></li>';
            }).join('') + '</ol>' : '<p class="est-p-vazio">Quando suas publicações forem lidas, as campeãs aparecem aqui.</p>') + '</section>';
    }

    function secHorarios(c) {
        const d = c.d;
        const dow = vetor(d.por_dia_semana, 7, 'dow'), hora = vetor(d.por_hora, 24, 'hora');
        const totEv = dow.reduce(function (a, b) { return a + b; }, 0);
        let h = '<section class="est-p s5">' + painelCab('Dia da semana', 'Interações por dia') +
            graficoBarras('dow', dow.map(function (v, i) {
                return { rot: DIAS_CURTO[i], v: v, tip: '<b class="est-tip-t">' + DIAS_SEMANA[i] + '</b>' + linhaTip('var(--g-acento)', 'Interações', fmt(v)) + (totEv ? linhaTip('var(--g-suave)', 'Do total', pct0((v / totEv) * 100)) : '') };
            }), { W: Math.min(480, larguraGrafico()), H: 260, valores: true, largMax: 40, rotulo: 'Interações por dia da semana' }) + '</section>';
        h += '<section class="est-p s7">' + painelCab('Horário de leitura', 'Interações por hora do dia') +
            graficoBarras('hora', hora.map(function (v, i) {
                return { rot: hh(i), v: v, tip: '<b class="est-tip-t">' + hh(i) + ' às ' + hh((i + 1) % 24) + '</b>' + linhaTip('var(--g-acento)', 'Interações', fmt(v)) };
            }), { H: 260, linha: true, passoRot: larguraGrafico() < 520 ? 4 : 2, rotulo: 'Interações por hora' }) + '</section>';
        h += '<section class="est-p s12">' + painelCab('Mapa de calor', 'Dia da semana × hora · quanto mais claro, mais movimento') +
            (Array.isArray(d.mapa) && d.mapa.length === 7 ? mapaCalor(d.mapa, c.dias) :
                '<p class="est-p-vazio">Para ver o mapa dia × hora, execute de novo o supabase-social.sql no Supabase.</p>') + '</section>';
        return h;
    }

    function desenharPainel() {
        const c = contexto();
        const h = { visao: secVisao, publico: secPublico, conteudo: secConteudo, horarios: secHorarios }[est.secao](c);
        const anima = est.animaPainel;
        ui.painel.innerHTML = h;
        ui.painel.classList.toggle('anima', anima);
        if (anima && !reduzMovimento) animarNumeros();
        est.animaPainel = false;
    }

    function trocarSecao(id) {
        if (est.secao === id) return;
        est.secao = id;
        est.animaPainel = true;
        ui.menu.forEach(function (b) {
            const on = b.dataset.secao === id;
            b.classList.toggle('ativa', on);
            b.setAttribute('aria-selected', String(on));
        });
        if (est.dados) { desenharPainel(); ui.painel.scrollTop = 0; }
    }

    /* ---------- exportar ---------- */

    function exportarCsv() {
        const serie = (est.dados && est.dados.serie) || [];
        const linhas = [['Data', 'Visualizações', 'Curtidas', 'Não gostei', 'Comentários', 'Novos seguidores', 'Seguidores (acumulado)']];
        serie.forEach(function (x) {
            linhas.push([dataLonga(x.dia), num(x.visualizacoes), num(x.curtidas), num(x.descurtidas), num(x.comentarios), num(x.novos_seguidores), num(x.seguidores)]);
        });
        const csv = '﻿' + linhas.map(function (r) {
            return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';');
        }).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = el('a'); a.href = url; a.download = 'auloo-estatisticas-' + new Date().toISOString().slice(0, 10) + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    /* ---------- tela ---------- */

    function mostrarMensagem(titulo, texto) {
        ui.corpo.hidden = true;
        ui.aviso.hidden = false;
        ui.aviso.replaceChildren(el('strong', null, titulo), el('p', null, texto));
    }

    function atualizarSelo() {
        if (!est.atualizadoEm) return;
        ui.selo.replaceChildren(el('i', 'est-pulso'), document.createTextNode('Ao vivo · atualizado às ' + est.atualizadoEm.toLocaleTimeString('pt-BR')));
    }

    function desenhar() {
        const t = est.dados.totais || {};
        const vazio = !num(t.visualizacoes) && !num(t.curtidas) && !num(t.comentarios) && !num(t.seguidores) && !num(t.descurtidas);
        ui.aviso.hidden = true;
        ui.corpo.hidden = false;
        ui.vazio.hidden = !vazio;
        desenharPainel();
        atualizarSelo();
    }

    async function carregar(primeira) {
        const db = window.supabaseClient;
        const id = atelieId();
        if (!db || !id) {
            mostrarMensagem('Estatísticas indisponíveis', 'Abra um ateliê para ver os números do canal.');
            return;
        }
        if (est.carregando) return;
        est.carregando = true;
        ui.atualizar.classList.add('girando');
        if (primeira && !est.dados) ui.selo.textContent = 'Carregando…';

        let tz = 'America/Sao_Paulo';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (_) { /* padrão */ }

        let r;
        try {
            r = await db.rpc('estatisticas_atelie', { p_atelier_id: String(id), p_dias: est.dias, p_tz: tz });
        } catch (erro) {
            r = { error: erro || new Error('Sem conexão') };   /* rede caiu: sem isto o painel travava em "carregando" */
        }

        est.carregando = false;
        ui.atualizar.classList.remove('girando');

        if (r.error) {
            if (ehErroDeInstalacao(r.error)) {
                mostrarMensagem('Falta ativar as estatísticas no banco',
                    'Execute o arquivo supabase-social.sql no SQL Editor do Supabase (uma vez) e recarregue esta página.');
            } else if (r.error.code === '42501') {
                mostrarMensagem('Sem permissão', 'Somente o dono do ateliê vê as estatísticas dele.');
            } else {
                mostrarMensagem('Não foi possível carregar', r.error.message || 'Tente novamente em instantes.');
            }
            return;
        }

        est.id = id;
        est.dados = r.data;
        est.atualizadoEm = new Date();
        const nome = $('atelie-nome');
        ui.sub.textContent = nome ? nome.textContent.trim() : '';
        desenhar();
    }

    function iniciarTimer() {
        pararTimer();
        est.timer = setInterval(function () { if (est.ativo && !document.hidden) carregar(false); }, INTERVALO);
    }
    function pararTimer() {
        if (est.timer) clearInterval(est.timer);
        est.timer = null;
    }

    /* ---------- abrir / fechar (tela cheia, como a Redação) ---------- */

    function abrir() {
        const main = $('atelie-main'), wc = $('wrapper-canal'), bv = $('btn-voltar-redacao');
        document.querySelectorAll('.aba-btn').forEach(function (b) { b.classList.toggle('ativa', b === ui.botao); });
        if (wc) wc.hidden = true;
        if (main) { main.classList.add('modo-estatisticas'); main.scrollTop = 0; }
        document.body.classList.add('atelie-modo-estatisticas');
        ui.tela.hidden = false;
        if (bv) bv.hidden = false;
        est.ativo = true;
        est.animaPainel = true;
        if (est.id !== atelieId()) est.dados = null;
        if (est.dados) desenhar();
        carregar(true);
        iniciarTimer();
    }

    function fechar() {
        if (!est.ativo) return;
        est.ativo = false;
        const main = $('atelie-main');
        if (main) main.classList.remove('modo-estatisticas');
        document.body.classList.remove('atelie-modo-estatisticas');
        ui.tela.hidden = true;
        pararTimer();
    }

    function voltarAoCanal() {
        const canal = document.querySelector('.aba-btn[data-aba="canal"]');
        if (canal) canal.click();   /* o atelie.js restaura tudo e o capture abaixo chama fechar() */
        else { fechar(); const wc = $('wrapper-canal'); if (wc) wc.hidden = false; }
    }

    /* ---------- montagem ---------- */

    const ICONE_GRAFICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';
    const ICONE_CSV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>';
    const ICONE_ATUALIZAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/></svg>';

    function botaoFerr(cls, rotulo, icone, texto) {
        const b = el('button', 'est-ferr ' + cls);
        b.type = 'button';
        b.title = rotulo;
        b.setAttribute('aria-label', rotulo);
        b.innerHTML = icone + (texto ? '<span>' + texto + '</span>' : '');
        return b;
    }

    function montar() {
        const main = $('atelie-main');
        const nav = document.querySelector('#atelie-abas .atelie-abas');
        if (!main || !nav) return false;

        ui.botao = el('button', 'aba-btn', 'Estatísticas');
        ui.botao.type = 'button';
        ui.botao.dataset.aba = 'estatisticas';
        nav.appendChild(ui.botao);

        const tela = el('section', 'est-tela');
        tela.id = 'estatisticas-tela';
        tela.hidden = true;
        tela.setAttribute('aria-label', 'Estatísticas do ateliê');
        ui.tela = tela;

        /* topo: título · período · ações */
        const topo = el('header', 'est-topo');
        const tit = el('div', 'est-titulo');
        tit.innerHTML = ICONE_GRAFICO;
        const tt = el('div');
        tt.appendChild(el('h2', null, 'Estatísticas'));
        ui.sub = el('p', null, '');
        tt.appendChild(ui.sub);
        tit.appendChild(tt);

        const periodos = el('div', 'est-periodos');
        periodos.setAttribute('role', 'group');
        periodos.setAttribute('aria-label', 'Período');
        PERIODOS.forEach(function (p) {
            const b = el('button', 'est-periodo' + (p[0] === est.dias ? ' ativo' : ''), p[1]);
            b.type = 'button';
            b.addEventListener('click', function () {
                est.dias = p[0];
                est.animaPainel = true;
                periodos.querySelectorAll('.est-periodo').forEach(function (x) { x.classList.toggle('ativo', x === b); });
                carregar(false);
            });
            periodos.appendChild(b);
        });

        const acoes = el('div', 'est-acoes');
        const csv = botaoFerr('est-csv', 'Exportar os números dia a dia (CSV)', ICONE_CSV, 'CSV');
        csv.addEventListener('click', function () { if (est.dados) exportarCsv(); });
        ui.atualizar = botaoFerr('est-atualizar', 'Atualizar agora', ICONE_ATUALIZAR, '');
        ui.atualizar.addEventListener('click', function () { carregar(false); });
        acoes.append(csv, ui.atualizar);
        topo.append(tit, periodos, acoes);

        /* menu de seções */
        const menu = el('nav', 'est-menu');
        menu.setAttribute('role', 'tablist');
        menu.setAttribute('aria-label', 'Seções das estatísticas');
        ui.menu = SECOES.map(function (s) {
            const b = el('button', 'est-aba' + (s[0] === est.secao ? ' ativa' : ''), s[1]);
            b.type = 'button';
            b.dataset.secao = s[0];
            b.setAttribute('role', 'tab');
            b.setAttribute('aria-selected', String(s[0] === est.secao));
            b.addEventListener('click', function () { trocarSecao(s[0]); });
            menu.appendChild(b);
            return b;
        });

        /* corpo */
        ui.corpo = el('div', 'est-corpo');
        ui.vazio = el('p', 'est-faixa-vazio', 'Ainda não há movimento. Quando alguém ler, curtir ou seguir seu canal, os números aparecem aqui e se atualizam sozinhos.');
        ui.vazio.hidden = true;
        ui.painel = el('div', 'est-painel');
        ui.corpo.append(ui.vazio, ui.painel);

        ui.aviso = el('div', 'est-aviso');
        ui.aviso.hidden = true;

        const rodape = el('footer', 'est-rodape');
        ui.selo = el('span', 'est-selo');
        rodape.appendChild(ui.selo);

        ui.tip = el('div', 'est-tip');
        ui.tip.setAttribute('role', 'tooltip');
        tela.append(topo, menu, ui.corpo, ui.aviso, rodape, ui.tip);
        main.appendChild(tela);

        ligarEventos(nav);
        ligarPainel();
        return true;
    }

    function ligarEventos(nav) {
        /* aba "Estatísticas": só nós tratamos este clique (o atelie.js não precisa saber dela) */
        nav.addEventListener('click', function (e) {
            const b = e.target.closest('.aba-btn');
            if (!b) return;
            if (b === ui.botao) { e.stopPropagation(); abrir(); }
            else fechar();
        }, true);

        /* "Voltar" da navbar (o mesmo da Redação) */
        document.addEventListener('click', function (e) {
            if (!est.ativo) return;
            if (!e.target.closest || !e.target.closest('#btn-voltar-redacao')) return;
            e.stopPropagation();
            e.preventDefault();
            voltarAoCanal();
        }, true);

        /* trocar de ateliê enquanto a tela está aberta */
        const nome = $('atelie-nome');
        if (nome && 'MutationObserver' in window) {
            new MutationObserver(function () {
                if (est.ativo && est.id !== atelieId()) { est.dados = null; est.animaPainel = true; carregar(true); }
            }).observe(nome, { childList: true, characterData: true, subtree: true });
        }
        /* girar o aparelho / redimensionar: redesenha os gráficos na nova largura */
        let ultimaLarg = 0, tRedim = 0;
        window.addEventListener('resize', function () {
            if (!est.ativo || !est.dados) return;
            clearTimeout(tRedim);
            tRedim = setTimeout(function () {
                const l = larguraGrafico();
                if (Math.abs(l - ultimaLarg) < 8) return;
                ultimaLarg = l;
                desenharPainel();
            }, 150);
        });
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden && est.ativo) carregar(false);
        });
    }

    function iniciar() {
        injetarCss();
        if (!montar()) return;
        window.AulooEstatisticas = { atualizar: function () { return carregar(false); } };
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar, { once: true });
    } else {
        iniciar();
    }
})();

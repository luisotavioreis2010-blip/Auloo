/* ============================================================
   AULOO — ABA "ESTATÍSTICAS" DO MEU ATELIÊ
   Arquivo: assets/js/estatisticas.js  (carregar no fim do <body> do atelie.html)

   - Injeta a aba "Estatísticas" ao lado de Publicações / Vídeos / Redação.
   - Dados vêm da função estatisticas_atelie (supabase-social.sql); só o dono vê.
   - "Ao vivo": atualiza sozinho a cada 20 s enquanto a aba está aberta.
   - O CSS (assets/css/estatisticas.css) é carregado por este script.
   ============================================================ */
(function () {
    'use strict';

    if (window.AulooEstatisticas) return;

    const INTERVALO = 20000;
    const PERIODOS = [[7, '7 dias'], [30, '30 dias'], [90, '90 dias'], [365, '1 ano']];
    const SERIES = [
        { k: 'visualizacoes',     nome: 'Visualizações',   cor: '#5c1a1a' },
        { k: 'curtidas',          nome: 'Curtidas',        cor: '#b8894a' },
        { k: 'descurtidas',       nome: 'Não gostei',      cor: '#6b7280' },
        { k: 'comentarios',       nome: 'Comentários',     cor: '#2f6f73' },
        { k: 'novos_seguidores',  nome: 'Novos seguidores', cor: '#7a4a9e' }
    ];
    const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
    const DIAS_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const reduzMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const script = document.currentScript;

    const est = {
        dias: 30,
        dados: null,
        anterior: null,
        id: null,
        ativo: false,
        carregando: false,
        timer: null,
        atualizadoEm: null,
        series: { visualizacoes: true, curtidas: true, descurtidas: false, comentarios: true, novos_seguidores: false },
        ordem: { col: 'visualizacoes', dir: -1 },
        filtro: '',
        mostrarTodos: false
    };

    const ui = {};

    /* ---------- utilidades ---------- */

    function el(tag, cls, txt) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt != null) e.textContent = txt;
        return e;
    }

    function num(v) { return Number(v) || 0; }
    function fmt(v) { return num(v).toLocaleString('pt-BR'); }
    function pct(v, casas) { return (Math.round(v * Math.pow(10, casas || 0)) / Math.pow(10, casas || 0)).toLocaleString('pt-BR') + '%'; }

    function dataBr(iso) {
        const p = String(iso).slice(0, 10).split('-');
        return p[2] + '/' + p[1];
    }

    function dataCompleta(iso) {
        try { return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }); }
        catch (_) { return ''; }
    }

    function atelieId() {
        try {
            const u = new URL(location.href).searchParams.get('id');
            if (u) return u;
        } catch (_) { /* segue */ }
        try { return localStorage.getItem('auloo:atelieAtivo'); } catch (_) { return null; }
    }

    function injetarCss() {
        if (document.getElementById('estatisticas-css')) return;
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

    function animarNumero(alvo, de, para) {
        if (reduzMovimento || de === para) { alvo.textContent = fmt(para); return; }
        const ini = performance.now();
        const dur = 700;
        function passo(t) {
            const k = Math.min(1, (t - ini) / dur);
            const e = 1 - Math.pow(1 - k, 3);
            alvo.textContent = fmt(Math.round(de + (para - de) * e));
            if (k < 1) requestAnimationFrame(passo);
        }
        requestAnimationFrame(passo);
    }

    function variacao(atual, anterior) {
        atual = num(atual); anterior = num(anterior);
        if (anterior === 0 && atual === 0) return { tipo: 'igual', texto: 'sem variação' };
        if (anterior === 0) return { tipo: 'sobe', texto: 'novo no período' };
        const v = ((atual - anterior) / anterior) * 100;
        if (Math.abs(v) < 0.5) return { tipo: 'igual', texto: 'estável' };
        return { tipo: v > 0 ? 'sobe' : 'desce', texto: (v > 0 ? '▲ ' : '▼ ') + pct(Math.abs(v), 0) };
    }

    function ehErroDeInstalacao(erro) {
        const m = String((erro && (erro.message || erro.details)) || '').toLowerCase();
        return erro && (erro.code === '42883' || erro.code === 'PGRST202' || m.indexOf('could not find the function') !== -1 || m.indexOf('does not exist') !== -1);
    }

    /* ---------- gráficos ---------- */

    function maximoLimpo(v) {
        if (v <= 5) return 5;
        const p = Math.pow(10, Math.floor(Math.log10(v)));
        const f = v / p;
        return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
    }

    function sparkline(valores, cor) {
        const W = 100, H = 28, n = valores.length;
        const max = Math.max.apply(null, valores.concat([1]));
        const pontos = valores.map(function (v, i) {
            const x = n <= 1 ? W : (i * W) / (n - 1);
            const y = H - 3 - (H - 6) * (v / max);
            return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        return '<svg class="est-spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
            '<polyline points="' + pontos + '" fill="none" stroke="' + cor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>';
    }

    function desenharGrafico() {
        const serie = est.dados.serie || [];
        const caixa = ui.grafico;
        const ativas = SERIES.filter(function (s) { return est.series[s.k]; });

        if (!serie.length) { caixa.textContent = 'Sem dados no período.'; return; }
        if (!ativas.length) { caixa.textContent = 'Escolha pelo menos uma métrica acima.'; return; }

        const W = 720, H = 260, L = 40, R = 14, T = 14, B = 28;
        const n = serie.length;
        let max = 1;
        ativas.forEach(function (s) { serie.forEach(function (d) { max = Math.max(max, num(d[s.k])); }); });
        const topo = maximoLimpo(max);
        const X = function (i) { return L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1)); };
        const Y = function (v) { return T + (H - T - B) * (1 - v / topo); };

        let svg = '<svg class="est-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Gráfico de desempenho do canal">';

        for (let g = 0; g <= 4; g++) {
            const v = (topo / 4) * g;
            const y = Y(v);
            svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" class="est-grade"/>' +
                '<text x="' + (L - 6) + '" y="' + (y + 3.5) + '" text-anchor="end" class="est-eixo">' + fmt(Math.round(v)) + '</text>';
        }

        const passo = Math.max(1, Math.ceil(n / 7));
        for (let i = 0; i < n; i += passo) {
            svg += '<text x="' + X(i) + '" y="' + (H - 8) + '" text-anchor="middle" class="est-eixo">' + dataBr(serie[i].dia) + '</text>';
        }

        ativas.forEach(function (s, idx) {
            const pts = serie.map(function (d, i) { return X(i).toFixed(1) + ',' + Y(num(d[s.k])).toFixed(1); });
            if (idx === 0) {
                svg += '<polygon points="' + X(0).toFixed(1) + ',' + Y(0) + ' ' + pts.join(' ') + ' ' + X(n - 1).toFixed(1) + ',' + Y(0) + '" fill="' + s.cor + '" opacity=".09"/>';
            }
            svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + s.cor + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
        });

        svg += '<line class="est-guia" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" visibility="hidden"/>';
        ativas.forEach(function (s) { svg += '<circle class="est-ponto" data-k="' + s.k + '" r="4" fill="#fff" stroke="' + s.cor + '" stroke-width="2.4" visibility="hidden"/>'; });
        svg += '<rect class="est-captura" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent"/></svg>';

        caixa.innerHTML = svg + '<div class="est-dica" hidden></div>';

        const svgEl = caixa.querySelector('svg');
        const guia = caixa.querySelector('.est-guia');
        const dica = caixa.querySelector('.est-dica');
        const pontos = caixa.querySelectorAll('.est-ponto');

        function mover(e) {
            const r = svgEl.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            let i = n <= 1 ? 0 : Math.round(((px - L) / (W - L - R)) * (n - 1));
            i = Math.max(0, Math.min(n - 1, i));
            const d = serie[i];
            const x = X(i);

            guia.setAttribute('x1', x); guia.setAttribute('x2', x); guia.setAttribute('visibility', 'visible');
            pontos.forEach(function (p) {
                p.setAttribute('cx', x);
                p.setAttribute('cy', Y(num(d[p.dataset.k])));
                p.setAttribute('visibility', 'visible');
            });

            dica.hidden = false;
            dica.replaceChildren();
            dica.appendChild(el('strong', null, dataCompleta(d.dia + 'T12:00:00')));
            ativas.forEach(function (s) {
                const linha = el('span', 'est-dica-linha');
                const bola = el('i'); bola.style.background = s.cor;
                linha.append(bola, el('em', null, s.nome), el('b', null, fmt(d[s.k])));
                dica.appendChild(linha);
            });

            const larg = caixa.clientWidth;
            const esq = (x / W) * larg;
            dica.style.left = Math.min(Math.max(esq + 12, 4), larg - dica.offsetWidth - 4) + 'px';
        }

        function sair() {
            guia.setAttribute('visibility', 'hidden');
            pontos.forEach(function (p) { p.setAttribute('visibility', 'hidden'); });
            dica.hidden = true;
        }

        svgEl.addEventListener('pointermove', mover);
        svgEl.addEventListener('pointerdown', mover);
        svgEl.addEventListener('pointerleave', sair);
    }

    /* ---------- blocos ---------- */

    function desenharKpis() {
        const d = est.dados, t = d.totais, p = d.periodo, serie = d.serie || [];
        const ant = est.anterior && est.anterior.id === est.id && est.anterior.dias === est.dias ? est.anterior.totais : null;

        const engajamento = num(p.visualizacoes.atual) ? ((num(p.curtidas.atual) + num(p.comentarios.atual)) / num(p.visualizacoes.atual)) * 100 : 0;
        const engAnt = num(p.visualizacoes.anterior) ? ((num(p.curtidas.anterior) + num(p.comentarios.anterior)) / num(p.visualizacoes.anterior)) * 100 : 0;
        const aprov = num(t.curtidas) + num(t.descurtidas) ? (num(t.curtidas) / (num(t.curtidas) + num(t.descurtidas))) * 100 : null;

        const cartoes = [
            { id: 'seguidores', nome: 'Seguidores', total: t.seguidores, per: p.seguidores, ser: serie.map(function (x) { return num(x.seguidores); }), cor: '#7a4a9e', extra: '+' + fmt(p.seguidores.atual) + ' no período' },
            { id: 'visualizacoes', nome: 'Visualizações', total: t.visualizacoes, per: p.visualizacoes, ser: serie.map(function (x) { return num(x.visualizacoes); }), cor: '#5c1a1a', extra: fmt(p.visualizacoes.atual) + ' no período' },
            { id: 'curtidas', nome: 'Curtidas', total: t.curtidas, per: p.curtidas, ser: serie.map(function (x) { return num(x.curtidas); }), cor: '#b8894a', extra: fmt(p.curtidas.atual) + ' no período' },
            { id: 'descurtidas', nome: 'Não gostei', total: t.descurtidas, per: p.descurtidas, ser: serie.map(function (x) { return num(x.descurtidas); }), cor: '#6b7280', inverso: true, extra: fmt(p.descurtidas.atual) + ' no período' },
            { id: 'comentarios', nome: 'Comentários', total: t.comentarios, per: p.comentarios, ser: serie.map(function (x) { return num(x.comentarios); }), cor: '#2f6f73', extra: fmt(p.comentarios.atual) + ' no período' },
            { id: 'publicacoes', nome: 'Publicações', total: t.publicacoes, per: p.publicacoes, cor: '#5c1a1a', extra: fmt(p.publicacoes.atual) + ' no período' },
            { id: 'videos', nome: 'Vídeos', total: t.videos, cor: '#5c1a1a', extra: 'no canal' },
            { id: 'engajamento', nome: 'Engajamento', texto: pct(engajamento, 1), per: { atual: engajamento, anterior: engAnt }, cor: '#2f6f73', extra: '(curtidas + comentários) ÷ views' },
            { id: 'aprovacao', nome: 'Aprovação', texto: aprov == null ? '—' : pct(aprov, 0), cor: '#b8894a', extra: 'curtidas ÷ (curtidas + não gostei)' }
        ];

        ui.kpis.replaceChildren();
        cartoes.forEach(function (c) {
            const card = el('div', 'est-kpi');
            card.appendChild(el('span', 'est-kpi-nome', c.nome));

            const valor = el('strong', 'est-kpi-valor');
            if (c.texto != null) {
                valor.textContent = c.texto;
            } else {
                const antes = ant ? num(ant[c.id]) : num(c.total);
                animarNumero(valor, antes, num(c.total));
                if (ant && antes !== num(c.total)) card.classList.add('mudou');
            }
            card.appendChild(valor);

            if (c.per) {
                const v = variacao(c.per.atual, c.per.anterior);
                let tipo = v.tipo;
                if (c.inverso && tipo !== 'igual') tipo = tipo === 'sobe' ? 'desce' : 'sobe';
                card.appendChild(el('span', 'est-var est-var-' + tipo, v.texto + (v.tipo === 'igual' ? '' : ' vs. período anterior')));
            }
            card.appendChild(el('span', 'est-kpi-extra', c.extra));

            if (c.ser && c.ser.length > 1) {
                const sp = el('div', 'est-spark-caixa');
                sp.innerHTML = sparkline(c.ser, c.cor);
                card.appendChild(sp);
            }
            ui.kpis.appendChild(card);
        });
    }

    function barras(valores, rotulos, destaque, titulo) {
        const max = Math.max.apply(null, valores.concat([1]));
        const wrap = el('div', 'est-barras');
        valores.forEach(function (v, i) {
            const b = el('div', 'est-col' + (i === destaque && v > 0 ? ' topo' : ''));
            const fill = el('span');
            fill.style.height = Math.max(v > 0 ? 6 : 2, (v / max) * 100) + '%';
            b.title = titulo(i, v);
            b.append(fill, el('i', null, rotulos[i]));
            wrap.appendChild(b);
        });
        return wrap;
    }

    function desenharInsights() {
        const d = est.dados, t = d.totais, posts = d.posts || [];
        ui.insights.replaceChildren();

        const dow = (d.por_dia_semana || []).map(function (x) { return num(x.eventos); });
        const hora = (d.por_hora || []).map(function (x) { return num(x.eventos); });
        const totalEv = dow.reduce(function (a, b) { return a + b; }, 0);
        const melhorDia = dow.indexOf(Math.max.apply(null, dow.concat([0])));
        const melhorHora = hora.indexOf(Math.max.apply(null, hora.concat([0])));

        /* quando publicar */
        const c1 = el('div', 'est-insight');
        c1.appendChild(el('h4', null, 'Quando seu público aparece'));
        if (totalEv >= 5) {
            c1.appendChild(el('p', 'est-insight-texto',
                'A maior atividade acontece ' + (melhorDia === 0 || melhorDia === 6 ? 'no ' : 'na ') + DIAS_SEMANA[melhorDia] +
                ' (' + pct((dow[melhorDia] / totalEv) * 100, 0) + ' do movimento), perto das ' + String(melhorHora).padStart(2, '0') + 'h.'));
            c1.appendChild(barras(dow, DIAS_CURTO, melhorDia, function (i, v) { return DIAS_SEMANA[i] + ': ' + v + ' interações'; }));
            c1.appendChild(el('p', 'est-dica-plano', 'Planeje publicar um pouco antes desse horário para pegar o pico de leitura.'));
        } else {
            c1.appendChild(el('p', 'est-insight-texto', 'Ainda há poucos dados para apontar o melhor dia e horário. Continue publicando.'));
        }
        ui.insights.appendChild(c1);

        /* horas */
        const c2 = el('div', 'est-insight');
        c2.appendChild(el('h4', null, 'Atividade por hora do dia'));
        const rotH = hora.map(function (_, i) { return i % 3 === 0 ? String(i).padStart(2, '0') : ''; });
        c2.appendChild(barras(hora, rotH, melhorHora, function (i, v) { return String(i).padStart(2, '0') + 'h: ' + v + ' interações'; }));
        ui.insights.appendChild(c2);

        /* campeã */
        const c3 = el('div', 'est-insight');
        c3.appendChild(el('h4', null, 'Publicação campeã'));
        const top = posts.length ? posts[0] : null;
        if (top && num(top.visualizacoes) > 0) {
            c3.appendChild(el('p', 'est-insight-destaque', top.title || 'Sem título'));
            c3.appendChild(el('p', 'est-insight-texto',
                fmt(top.visualizacoes) + ' visualizações · ' + fmt(top.curtidas) + ' curtidas · ' + fmt(top.comentarios) + ' comentários'));
            const media = t.publicacoes ? Math.round(num(t.visualizacoes) / num(t.publicacoes)) : 0;
            c3.appendChild(el('p', 'est-dica-plano', 'Média do canal: ' + fmt(media) + ' visualizações por publicação. Use a campeã como modelo de tema e formato.'));
        } else {
            c3.appendChild(el('p', 'est-insight-texto', 'Quando suas publicações forem lidas, a campeã aparece aqui.'));
        }
        ui.insights.appendChild(c3);

        /* ritmo */
        const c4 = el('div', 'est-insight');
        c4.appendChild(el('h4', null, 'Ritmo de publicação'));
        const datas = posts.map(function (p) { return new Date(p.created_at).getTime(); }).filter(Boolean);
        if (datas.length) {
            const dias = Math.floor((Date.now() - Math.max.apply(null, datas)) / 86400000);
            c4.appendChild(el('p', 'est-insight-destaque', dias <= 0 ? 'Publicou hoje' : 'Última publicação há ' + dias + (dias === 1 ? ' dia' : ' dias')));
            const pp = d.periodo.publicacoes;
            c4.appendChild(el('p', 'est-insight-texto', fmt(pp.atual) + ' no período (antes: ' + fmt(pp.anterior) + ').'));
            c4.appendChild(el('p', 'est-dica-plano', dias > 14
                ? 'Faz mais de duas semanas sem publicar: um texto curto já ajuda a manter seus seguidores por perto.'
                : 'Bom ritmo: manter uma frequência regular faz o canal crescer de forma constante.'));
        } else {
            c4.appendChild(el('p', 'est-insight-texto', 'Você ainda não publicou. A primeira publicação inaugura as estatísticas.'));
        }
        ui.insights.appendChild(c4);

        /* aprovação */
        const c5 = el('div', 'est-insight');
        c5.appendChild(el('h4', null, 'Como o público avalia'));
        const likes = num(t.curtidas), dis = num(t.descurtidas);
        if (likes + dis > 0) {
            const ap = (likes / (likes + dis)) * 100;
            c5.appendChild(el('p', 'est-insight-destaque', pct(ap, 0) + ' de aprovação'));
            const trilha = el('div', 'est-aprov');
            const ok = el('span'); ok.style.width = ap + '%';
            trilha.appendChild(ok);
            c5.appendChild(trilha);
            c5.appendChild(el('p', 'est-insight-texto', fmt(likes) + ' curtidas · ' + fmt(dis) + ' não gostei'));
            c5.appendChild(el('p', 'est-dica-plano', ap < 70
                ? 'A aprovação está baixa: confira nos comentários o que não agradou.'
                : 'O público está gostando do que você escreve.'));
        } else {
            c5.appendChild(el('p', 'est-insight-texto', 'Sem avaliações ainda.'));
        }
        ui.insights.appendChild(c5);
    }

    function linhasTabela() {
        let lista = (est.dados.posts || []).map(function (p) {
            const v = num(p.visualizacoes), c = num(p.curtidas), ds = num(p.descurtidas), cm = num(p.comentarios);
            return {
                id: p.id, titulo: p.title || 'Sem título', criada: p.created_at,
                visualizacoes: v, curtidas: c, descurtidas: ds, comentarios: cm,
                aprovacao: c + ds ? (c / (c + ds)) * 100 : -1,
                engajamento: v ? ((c + cm) / v) * 100 : -1
            };
        });
        if (est.filtro) {
            const q = est.filtro.toLowerCase();
            lista = lista.filter(function (l) { return l.titulo.toLowerCase().indexOf(q) !== -1; });
        }
        const { col, dir } = est.ordem;
        lista.sort(function (a, b) {
            const x = col === 'titulo' ? a.titulo.toLowerCase() : col === 'criada' ? new Date(a.criada).getTime() : a[col];
            const y = col === 'titulo' ? b.titulo.toLowerCase() : col === 'criada' ? new Date(b.criada).getTime() : b[col];
            return (x > y ? 1 : x < y ? -1 : 0) * dir;
        });
        return lista;
    }

    function desenharTabela() {
        const lista = linhasTabela();
        const mapaAnt = {};
        if (est.anterior && est.anterior.id === est.id) {
            (est.anterior.posts || []).forEach(function (p) { mapaAnt[p.id] = p; });
        }
        const maxViews = Math.max.apply(null, lista.map(function (l) { return l.visualizacoes; }).concat([1]));

        ui.tabelaCorpo.replaceChildren();
        const visiveis = est.mostrarTodos ? lista : lista.slice(0, 10);

        if (!visiveis.length) {
            const tr = el('tr');
            const td = el('td', 'est-vazio-linha', est.filtro ? 'Nenhuma publicação encontrada.' : 'Nenhuma publicação ainda.');
            td.colSpan = 8;
            tr.appendChild(td);
            ui.tabelaCorpo.appendChild(tr);
        }

        visiveis.forEach(function (l) {
            const antes = mapaAnt[l.id];
            const tr = el('tr');
            const tdT = el('td', 'est-celula-titulo'); tdT.appendChild(el('span', null, l.titulo)); tr.appendChild(tdT);
            tr.appendChild(el('td', 'est-celula-data', dataCompleta(l.criada)));

            const tdV = el('td', 'est-celula-views');
            tdV.appendChild(el('b', null, fmt(l.visualizacoes)));
            const barra = el('span', 'est-mini'); const fill = el('i'); fill.style.width = (l.visualizacoes / maxViews) * 100 + '%'; barra.appendChild(fill);
            tdV.appendChild(barra);
            tr.appendChild(tdV);

            [['curtidas', l.curtidas], ['descurtidas', l.descurtidas], ['comentarios', l.comentarios]].forEach(function (par) {
                const td = el('td', null, fmt(par[1]));
                if (antes && num(antes[par[0]]) !== par[1]) td.classList.add('mudou');
                tr.appendChild(td);
            });
            if (antes && num(antes.visualizacoes) !== l.visualizacoes) tdV.classList.add('mudou');

            tr.appendChild(el('td', null, l.aprovacao < 0 ? '—' : pct(l.aprovacao, 0)));
            tr.appendChild(el('td', null, l.engajamento < 0 ? '—' : pct(l.engajamento, 1)));
            ui.tabelaCorpo.appendChild(tr);
        });

        ui.maisBtn.hidden = lista.length <= 10;
        ui.maisBtn.textContent = est.mostrarTodos ? 'Mostrar menos' : 'Ver todas (' + lista.length + ')';

        ui.tabelaCab.querySelectorAll('th[data-col]').forEach(function (th) {
            const ativo = th.dataset.col === est.ordem.col;
            th.classList.toggle('ordenada', ativo);
            th.setAttribute('aria-sort', ativo ? (est.ordem.dir === 1 ? 'ascending' : 'descending') : 'none');
            th.dataset.seta = ativo ? (est.ordem.dir === 1 ? '▲' : '▼') : '';
        });
    }

    function exportarCsv() {
        const linhas = [['Título', 'Publicada em', 'Visualizações', 'Curtidas', 'Não gostei', 'Comentários', 'Aprovação %', 'Engajamento %']];
        linhasTabela().forEach(function (l) {
            linhas.push([l.titulo, String(l.criada).slice(0, 10), l.visualizacoes, l.curtidas, l.descurtidas, l.comentarios,
                l.aprovacao < 0 ? '' : Math.round(l.aprovacao), l.engajamento < 0 ? '' : l.engajamento.toFixed(1)]);
        });
        const csv = '﻿' + linhas.map(function (r) {
            return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';');
        }).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = el('a'); a.href = url; a.download = 'estatisticas-auloo.csv';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    /* ---------- tela ---------- */

    function mostrarMensagem(titulo, texto) {
        ui.conteudo.hidden = true;
        ui.aviso.hidden = false;
        ui.aviso.replaceChildren(el('strong', null, titulo), el('p', null, texto));
    }

    function desenhar() {
        const d = est.dados;
        ui.aviso.hidden = true;
        ui.conteudo.hidden = false;

        const t = d.totais;
        const vazio = !num(t.visualizacoes) && !num(t.curtidas) && !num(t.comentarios) && !num(t.seguidores) && !num(t.descurtidas);
        ui.vazio.hidden = !vazio;

        desenharKpis();
        desenharGrafico();
        desenharInsights();
        desenharTabela();
        atualizarSelo();
    }

    function atualizarSelo() {
        if (!est.atualizadoEm) return;
        const h = est.atualizadoEm.toLocaleTimeString('pt-BR');
        ui.selo.replaceChildren(el('i', 'est-pulso'), document.createTextNode(' Ao vivo · atualizado às ' + h));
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

        const r = await db.rpc('estatisticas_atelie', { p_atelier_id: String(id), p_dias: est.dias, p_tz: tz });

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

        if (est.dados) est.anterior = { id: est.id, dias: est.dias, totais: est.dados.totais, posts: est.dados.posts };
        est.id = id;
        est.dados = r.data;
        est.atualizadoEm = new Date();
        desenhar();
    }

    function iniciarTimer() {
        pararTimer();
        est.timer = setInterval(function () {
            if (est.ativo && !document.hidden) carregar(false);
        }, INTERVALO);
    }

    function pararTimer() {
        if (est.timer) clearInterval(est.timer);
        est.timer = null;
    }

    function abrir() {
        document.querySelectorAll('.aba-btn').forEach(function (b) { b.classList.toggle('ativa', b === ui.botao); });
        ['aba-canal', 'aba-videos'].forEach(function (id) {
            const s = document.getElementById(id);
            if (s) s.classList.remove('ativa');
        });
        ui.secao.classList.add('ativa');
        est.ativo = true;
        if (est.id !== atelieId()) { est.dados = null; est.anterior = null; }
        carregar(true);
        iniciarTimer();
    }

    function fechar() {
        est.ativo = false;
        ui.secao.classList.remove('ativa');
        pararTimer();
    }

    function montar() {
        const wrapper = document.getElementById('wrapper-canal');
        const nav = document.querySelector('#atelie-abas .atelie-abas');
        if (!wrapper || !nav) return false;

        ui.botao = el('button', 'aba-btn', 'Estatísticas');
        ui.botao.type = 'button';
        ui.botao.dataset.aba = 'estatisticas';
        nav.appendChild(ui.botao);

        const sec = el('section', 'aba-conteudo');
        sec.id = 'aba-estatisticas';
        ui.secao = sec;

        /* barra de controle */
        const barra = el('div', 'est-barra');
        const periodos = el('div', 'est-periodos');
        periodos.setAttribute('role', 'group');
        periodos.setAttribute('aria-label', 'Período');
        PERIODOS.forEach(function (p) {
            const b = el('button', 'est-periodo' + (p[0] === est.dias ? ' ativo' : ''), p[1]);
            b.type = 'button';
            b.addEventListener('click', function () {
                est.dias = p[0];
                periodos.querySelectorAll('.est-periodo').forEach(function (x) { x.classList.toggle('ativo', x === b); });
                carregar(false);
            });
            periodos.appendChild(b);
        });
        ui.selo = el('span', 'est-selo');
        ui.atualizar = el('button', 'est-atualizar');
        ui.atualizar.type = 'button';
        ui.atualizar.title = 'Atualizar agora';
        ui.atualizar.setAttribute('aria-label', 'Atualizar agora');
        ui.atualizar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 4v5h-5"/></svg>';
        ui.atualizar.addEventListener('click', function () { carregar(false); });
        barra.append(periodos, ui.selo, ui.atualizar);

        ui.aviso = el('div', 'est-aviso'); ui.aviso.hidden = true;
        ui.conteudo = el('div', 'est-conteudo');
        ui.vazio = el('p', 'est-dica-vazio', 'Quando alguém ler, curtir ou seguir seu canal, os números aparecem aqui e se atualizam sozinhos.');
        ui.vazio.hidden = true;
        ui.kpis = el('div', 'est-kpis');

        /* gráfico */
        const blocoGrafico = el('div', 'est-bloco');
        const cab = el('div', 'est-bloco-cab');
        cab.appendChild(el('h3', null, 'Crescimento e queda'));
        const chips = el('div', 'est-chips');
        SERIES.forEach(function (s) {
            const c = el('button', 'est-chip' + (est.series[s.k] ? ' ativo' : ''));
            c.type = 'button';
            c.setAttribute('aria-pressed', String(!!est.series[s.k]));
            const bola = el('i'); bola.style.background = s.cor;
            c.append(bola, document.createTextNode(s.nome));
            c.addEventListener('click', function () {
                est.series[s.k] = !est.series[s.k];
                c.classList.toggle('ativo', est.series[s.k]);
                c.setAttribute('aria-pressed', String(est.series[s.k]));
                if (est.dados) desenharGrafico();
            });
            chips.appendChild(c);
        });
        cab.appendChild(chips);
        ui.grafico = el('div', 'est-grafico');
        blocoGrafico.append(cab, ui.grafico);

        /* insights */
        const blocoIns = el('div', 'est-bloco');
        blocoIns.appendChild(el('h3', null, 'Para planejar suas publicações'));
        ui.insights = el('div', 'est-insights');
        blocoIns.appendChild(ui.insights);

        /* tabela */
        const blocoTab = el('div', 'est-bloco');
        const cabT = el('div', 'est-bloco-cab');
        cabT.appendChild(el('h3', null, 'Desempenho por publicação'));
        const ferr = el('div', 'est-ferramentas');
        const busca = el('input', 'est-busca');
        busca.type = 'search'; busca.placeholder = 'Buscar publicação…'; busca.setAttribute('aria-label', 'Buscar publicação');
        busca.addEventListener('input', function () { est.filtro = busca.value.trim(); if (est.dados) desenharTabela(); });
        const csv = el('button', 'est-csv', 'Exportar CSV');
        csv.type = 'button';
        csv.addEventListener('click', function () { if (est.dados) exportarCsv(); });
        ferr.append(busca, csv);
        cabT.appendChild(ferr);

        const rolagem = el('div', 'est-tabela-rolagem');
        const tabela = el('table', 'est-tabela');
        const cols = [['titulo', 'Publicação'], ['criada', 'Publicada'], ['visualizacoes', 'Views'], ['curtidas', 'Curtidas'],
            ['descurtidas', 'Não gostei'], ['comentarios', 'Coment.'], ['aprovacao', 'Aprovação'], ['engajamento', 'Engaj.']];
        const thead = el('thead'); const trh = el('tr');
        cols.forEach(function (c) {
            const th = el('th', null, c[1]);
            th.dataset.col = c[0];
            th.tabIndex = 0;
            const ordenar = function () {
                if (est.ordem.col === c[0]) est.ordem.dir *= -1;
                else est.ordem = { col: c[0], dir: c[0] === 'titulo' ? 1 : -1 };
                if (est.dados) desenharTabela();
            };
            th.addEventListener('click', ordenar);
            th.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ordenar(); } });
            trh.appendChild(th);
        });
        thead.appendChild(trh);
        ui.tabelaCab = thead;
        ui.tabelaCorpo = el('tbody');
        tabela.append(thead, ui.tabelaCorpo);
        rolagem.appendChild(tabela);

        ui.maisBtn = el('button', 'est-mais');
        ui.maisBtn.type = 'button';
        ui.maisBtn.addEventListener('click', function () { est.mostrarTodos = !est.mostrarTodos; desenharTabela(); });
        blocoTab.append(cabT, rolagem, ui.maisBtn);

        ui.conteudo.append(ui.vazio, ui.kpis, blocoGrafico, blocoIns, blocoTab);
        sec.append(barra, ui.aviso, ui.conteudo);
        wrapper.appendChild(sec);

        ui.botao.addEventListener('click', abrir);

        /* qualquer outra aba fecha esta (o atelie.js cuida das outras seções) */
        nav.addEventListener('click', function (e) {
            const b = e.target.closest('.aba-btn');
            if (b && b !== ui.botao) fechar();
        }, true);

        /* trocar de ateliê enquanto a aba está aberta */
        const nome = document.getElementById('atelie-nome');
        if (nome && 'MutationObserver' in window) {
            new MutationObserver(function () {
                if (est.ativo && est.id !== atelieId()) { est.dados = null; est.anterior = null; carregar(true); }
            }).observe(nome, { childList: true, characterData: true, subtree: true });
        }

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden && est.ativo) carregar(false);
        });

        return true;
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
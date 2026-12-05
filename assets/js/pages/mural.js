/* ==============================================
   MURAL.JS — v8
   Lista de publicações, leitura (?post=ID), página do escritor
   (?autor=ID[&canal=ID]), painel "Mais sobre o autor", curtidas,
   comentários, salvos, ordenação e compartilhar.
   Usa window.utils (utils.js). Tabelas/visões opcionais (o mural funciona sem elas):
   post_likes, post_comments, perfis_publicos, videos.

   Painel "Mais sobre o autor" (markup em comunidade.html, estilos em canal.css):
     >= 1367px   fixo e sempre aberto no modo leitura (empurra o conteúdo)
     < 1367px    fechado; abre sobreposto pelo botão "Saiba mais sobre o autor"
                 (celular <= 768px: tela inteira)
   ============================================== */
(function () {
    'use strict';

    if (window.__aulooMuralCarregado) return;
    window.__aulooMuralCarregado = true;

    const U = window.utils;
    const PAGINA = 12;
    const MAX_COMENTARIO = 1000;
    const CHAVE_SALVOS = 'auloo_mural_salvos';
    // Atenção: esta checagem só esconde o botão. A proteção real é a política (RLS) do Supabase.
    const EMAIL_ADMIN = 'luisotavioreis2010@gmail.com';
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const COLUNAS_CANAL = 'id, owner_id, name, handle, description, avatar_url, cover_url, ' +
        'avatar_position, avatar_zoom, cover_position, cover_zoom';

    /* Acima desta largura o painel do autor é fixo; abaixo, é uma gaveta. */
    const mqPainelFixo = window.matchMedia('(min-width: 1367px)');

    /* E-mail que recebe as denúncias (ainda será criado). Enquanto estiver vazio,
       o botão "Denunciar" abre o programa de e-mail do usuário com o texto pronto
       e ele só escolhe o destinatário. Depois: const EMAIL_DENUNCIAS = 'denuncias@seudominio.com'; */
    const EMAIL_DENUNCIAS = '';

    const ICONES = {
        descurtir: 'M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zM17 2h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17',
        bandeira: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
        seguir: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
        seguindo: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM17 11l2 2 4-4',
        coracao: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z',
        comentario: 'M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
        salvar: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
        compartilhar: 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13',
        seta: 'M5 12h14M13 6l6 6-6 6',
        lixeira: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5m4-5v5',
        autor: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
        play: 'M5 3l14 9-14 9V3z'
    };

    const estado = {
        db: null, usuarioId: null, usuarioEmail: '', usuarioNome: '', usuarioFoto: '',
        posts: [], indice: {}, offset: 0, temMais: false, carregando: false, erro: false,
        filtro: 'Todos', termo: '', ordem: 'recentes', soSalvos: false,
        likesAtivo: true, comentariosAtivo: true, msgComentarios: '',
        curtidas: {}, ncom: {}, salvos: [],
        descurtidas: {}, seguindo: {}, dislikesAtivo: true, seguirAtivo: true, viewsAtivo: true,
        perfis: {}, tentados: {}, canais: {}, canaisTentados: {}, perfisCanal: {},
        view: 'lista', postAtual: null, scrollLista: 0, fichaNoEsc: false, leituraToken: 0,
        painelAberto: false
    };
    const els = {};

    /* ---------- helpers ---------- */

    function criar(tag, classe, texto) {
        const e = document.createElement(tag);
        if (classe) e.className = classe;
        if (texto != null) e.textContent = texto;
        return e;
    }

    function svg(d) {
        const s = document.createElementNS(SVG_NS, 'svg');
        s.setAttribute('viewBox', '0 0 24 24');
        s.setAttribute('fill', 'none');
        s.setAttribute('stroke', 'currentColor');
        s.setAttribute('stroke-width', '1.8');
        s.setAttribute('stroke-linecap', 'round');
        s.setAttribute('stroke-linejoin', 'round');
        s.setAttribute('aria-hidden', 'true');
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        s.appendChild(p);
        return s;
    }

    function todos(seletor) {
        return Array.prototype.slice.call(document.querySelectorAll(seletor));
    }

    function getDb() {
        return window.supabaseClient ||
            (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
    }

    async function aguardarDb() {
        for (let i = 0; i < 30; i++) {
            const d = getDb();
            if (d) return d;
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        return null;
    }

    function usuarioEhAdmin() {
        return estado.usuarioEmail === EMAIL_ADMIN;
    }

    function normalizar(s) {
        return String(s == null ? '' : s)
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
    }

    function textoPlano(html) {
        const doc = new DOMParser().parseFromString(
            '<body>' + String(html || '').replace(
                /<\/(p|li|h[1-6]|div|blockquote|figcaption)>/gi, '</$1> '
            ) + '</body>',
            'text/html'
        );
        return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function tempoRelativo(data) {
        const t = U.tempoRelativo(data);
        return /^\d+(min|h|d)$/.test(t) ? t + ' atrás' : t;
    }

    function dataLonga(data) {
        try {
            return new Date(data).toLocaleDateString('pt-BR', {
                day: 'numeric', month: 'long', year: 'numeric'
            });
        } catch (_) {
            return '';
        }
    }

    function lerSalvos() {
        try {
            const v = JSON.parse(localStorage.getItem(CHAVE_SALVOS) || '[]');
            return Array.isArray(v) ? v.map(String) : [];
        } catch (_) {
            return [];
        }
    }

    function gravarSalvos() {
        try {
            localStorage.setItem(CHAVE_SALVOS, JSON.stringify(estado.salvos));
        } catch (_) { /* vale só nesta visita */ }
    }

    function limitar(v, min, max) {
        return Math.max(min, Math.min(max, v));
    }

    function lerPosicao(texto) {
        const p = String(texto || '50% 50%').split(' ');
        return [limitar(parseFloat(p[0]) || 50, 0, 100), limitar(parseFloat(p[1]) || 50, 0, 100)];
    }

    const urlPost = function (id) { return '?post=' + encodeURIComponent(id); };
    const urlAutor = function (id, canal) {
        return '?autor=' + encodeURIComponent(id) + (canal ? '&canal=' + encodeURIComponent(canal) : '');
    };
    const param = function (n) { return new URLSearchParams(location.search).get(n); };
    const achar = function (id) { return estado.indice[String(id)] || null; };
    const semModificador = function (e) { return !(e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1); };

    /* Capa: nos cards a imagem preenche o espaço; na leitura aparece inteira,
       com uma cópia desfocada preenchendo as sobras (comFundo = true). */
    function montarCapa(wrap, url, comFundo) {
        const img = criar('img');
        img.src = url;
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.onerror = function () {
            wrap.classList.add('sem-capa');
            wrap.replaceChildren();
        };

        if (comFundo) {
            const fundo = criar('span', 'capa-fundo');
            fundo.setAttribute('aria-hidden', 'true');
            fundo.style.backgroundImage = 'url("' + String(url).replace(/"/g, '%22') + '")';
            wrap.appendChild(fundo);
        }
        wrap.appendChild(img);
    }

    /* ---------- identidade dos escritores ---------- */

    function identidade(id) {
        return estado.perfis[id] || { nome: '', avatar: '' };
    }

    function nomeDe(id) {
        return identidade(id).nome || 'Anônimo';
    }

    /* Devolve as linhas da consulta, ou null se ela falhou. */
    async function buscarEm(tabela, colunas, coluna, ids) {
        try {
            const r = await estado.db.from(tabela).select(colunas).in(coluna, ids);
            if (r.error) throw r.error;
            return r.data || [];
        } catch (e) {
            console.warn('Não foi possível consultar ' + tabela + ':', e);
            return null;
        }
    }

    /*
     * Prioridade: profiles (nome e foto pessoal) > perfis_publicos > ateliers (só o nome).
     * A imagem do Ateliê nunca substitui o avatar pessoal.
     */
    async function buscarIdentidades(alvo) {
        function mesclar(id, nome, avatar, doPerfil) {
            if (!id) return;
            const p = estado.perfis[id] || (estado.perfis[id] = { nome: '', avatar: '' });
            if (nome && !p.nome) p.nome = nome;
            if (avatar && (doPerfil || !p.avatar)) p.avatar = avatar;
        }

        const publico = await buscarEm('perfis_publicos', 'id, full_name, avatar_url', 'id', alvo);
        (publico || []).forEach(function (p) { mesclar(p.id, p.full_name, p.avatar_url, false); });

        const perfis = await buscarEm('profiles', 'id, full_name, avatar_url', 'id', alvo);
        (perfis || []).forEach(function (p) { mesclar(p.id, p.full_name, p.avatar_url, true); });

        const semNome = alvo.filter(function (id) { return !identidade(id).nome; });
        if (semNome.length) {
            const canais = await buscarEm('ateliers', 'owner_id, name', 'owner_id', semNome);
            (canais || []).forEach(function (a) { mesclar(a.owner_id, a.name, '', false); });
        }

        /* Metadados da sessão: fallback apenas para o próprio usuário. */
        if (estado.usuarioId && alvo.indexOf(estado.usuarioId) !== -1) {
            mesclar(estado.usuarioId, estado.usuarioNome, estado.usuarioFoto, false);
        }
    }

    /* Cada id é consultado uma vez; chamadas simultâneas esperam a mesma consulta. */
    async function resolverIdentidades(ids) {
        const unicos = (ids || []).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
        const novos = unicos.filter(function (id) { return !estado.tentados[id]; });

        if (novos.length) {
            const tarefa = buscarIdentidades(novos);
            novos.forEach(function (id) {
                estado.tentados[id] = tarefa;
                if (!estado.perfis[id]) estado.perfis[id] = { nome: '', avatar: '' };
            });
        }
        await Promise.all(unicos.map(function (id) { return estado.tentados[id]; }));
    }

    /* O avatar do card é a imagem do canal (ateliers.avatar_url), ligada por posts.atelier_id. */
    async function resolverCanais(lista) {
        const ids = (lista || [])
            .map(function (p) { return p && p.atelier_id ? String(p.atelier_id) : ''; })
            .filter(function (id, i, arr) { return id && arr.indexOf(id) === i && !estado.canaisTentados[id]; });

        if (ids.length) {
            const dados = await buscarEm('ateliers', 'id, name, avatar_url', 'id', ids);
            if (dados) {
                dados.forEach(function (c) {
                    estado.canais[String(c.id)] = { nome: c.name || '', avatar: c.avatar_url || '' };
                });
                ids.forEach(function (id) { estado.canaisTentados[id] = true; });
            }
        }

        (lista || []).forEach(function (p) {
            const canal = p && p.atelier_id ? estado.canais[String(p.atelier_id)] : null;
            p._avatarCanal = canal && canal.avatar ? canal.avatar : '';
            p._nomeCanal = canal && canal.nome ? canal.nome : '';
        });
    }

    /* ---------- dados ---------- */

    function prepararPost(p) {
        const plano = textoPlano(p.content);
        p._plano = normalizar((p.title || '') + ' ' + (p.category || '') + ' ' + plano);
        p._min = Math.max(1, Math.round((plano.split(/\s+/).length || 1) / 200));
        estado.indice[String(p.id)] = p;
        return p;
    }

    async function carregarCurtidas(lista) {
        if (!estado.likesAtivo || !lista.length) return;

        const r = await estado.db
            .from('post_likes')
            .select('post_id, user_id')
            .in('post_id', lista.map(function (p) { return p.id; }));

        if (r.error) {
            estado.likesAtivo = false;
            console.warn('post_likes indisponível:', r.error.message);
            return;
        }

        lista.forEach(function (p) { estado.curtidas[p.id] = { n: 0, eu: false, ocupado: false }; });

        (r.data || []).forEach(function (l) {
            const c = estado.curtidas[l.post_id];
            if (!c) return;
            c.n++;
            if (l.user_id === estado.usuarioId) c.eu = true;
        });
    }

    async function carregarContagemComentarios(lista) {
        if (!estado.comentariosAtivo || !lista.length) return;

        const r = await estado.db
            .from('post_comments')
            .select('post_id')
            .in('post_id', lista.map(function (p) { return p.id; }));

        if (r.error) {
            estado.comentariosAtivo = false;
            estado.msgComentarios = r.error.message || '';
            console.warn('post_comments indisponível:', r.error.message);
            return;
        }

        lista.forEach(function (p) { estado.ncom[p.id] = 0; });
        (r.data || []).forEach(function (c) {
            estado.ncom[c.post_id] = (estado.ncom[c.post_id] || 0) + 1;
        });
    }

    /* "Não gostei" do usuário atual para uma lista de publicações (1 consulta). */
    async function carregarDescurtidasLista(lista) {
        if (!estado.dislikesAtivo || !estado.usuarioId || !lista.length) return;

        const ids = lista.map(function (p) { return p.id; });
        const r = await estado.db
            .from('post_dislikes')
            .select('post_id')
            .eq('user_id', estado.usuarioId)
            .in('post_id', ids);

        if (r.error) {
            estado.dislikesAtivo = false;
            console.warn('post_dislikes indisponível:', r.error.message);
            return;
        }

        const meus = {};
        (r.data || []).forEach(function (x) { meus[x.post_id] = true; });
        ids.forEach(function (id) {
            const c = estado.descurtidas[id] || (estado.descurtidas[id] = { eu: false, ocupado: false });
            c.eu = !!meus[id];
        });
    }

    /* Carrega autor, canal, curtidas e comentários só das publicações que ainda não os têm. */
    async function carregarExtras(lista) {
        const pend = lista.filter(function (p) { return !p._extras; });
        if (!pend.length) return;

        await Promise.all([
            resolverIdentidades(pend.map(function (p) { return p.author_id; })),
            resolverCanais(pend),
            carregarCurtidas(pend),
            carregarContagemComentarios(pend),
            carregarDescurtidasLista(pend)
        ]);

        pend.forEach(function (p) { p._extras = true; });
    }

    async function carregarPagina(reiniciar) {
        if (estado.carregando) return;

        estado.carregando = true;
        let novos = [];

        try {
            if (reiniciar) {
                estado.posts = [];
                estado.indice = {};
                estado.offset = 0;
                estado.curtidas = {};
                estado.ncom = {};
                estado.erro = false;
                renderizar();
            }

            const r = await estado.db
                .from('posts')
                .select('*')
                .order('created_at', { ascending: false })
                .range(estado.offset, estado.offset + PAGINA - 1);

            if (r.error) throw r.error;

            const recebidos = (r.data || []).map(prepararPost);
            await carregarExtras(recebidos);

            /* Publicações novas podem empurrar a paginação: evita cards repetidos. */
            const jaTem = {};
            estado.posts.forEach(function (p) { jaTem[String(p.id)] = true; });
            novos = recebidos.filter(function (p) { return !jaTem[String(p.id)]; });

            estado.posts = estado.posts.concat(novos);
            estado.offset += recebidos.length;
            estado.temMais = recebidos.length === PAGINA;
            estado.erro = false;
        } catch (e) {
            console.error('Mural:', e);
            novos = [];
            if (!estado.posts.length) {
                estado.erro = true;
            } else {
                U.toast('Não foi possível carregar mais publicações.', true);
            }
        } finally {
            estado.carregando = false;
        }

        construirFiltros();
        renderizar(reiniciar || estado.ordem !== 'recentes' ? null : novos);
    }

    /* ---------- filtros, busca e ordem ---------- */

    function visiveis(lista) {
        const termo = normalizar(estado.termo);

        const r = lista.filter(function (p) {
            if (estado.soSalvos && estado.salvos.indexOf(String(p.id)) === -1) return false;
            if (estado.filtro !== 'Todos' && p.category !== estado.filtro) return false;
            return !termo ||
                (p._plano + ' ' + normalizar(identidade(p.author_id).nome)).indexOf(termo) !== -1;
        });

        if (estado.ordem === 'curtidas') {
            return r.sort(function (a, b) {
                return ((estado.curtidas[b.id] || {}).n || 0) - ((estado.curtidas[a.id] || {}).n || 0);
            });
        }
        if (estado.ordem === 'comentadas') {
            return r.sort(function (a, b) {
                return (estado.ncom[b.id] || 0) - (estado.ncom[a.id] || 0);
            });
        }
        return r;
    }

    function construirFiltros() {
        const contagem = {};
        estado.posts.forEach(function (p) {
            if (p.category) contagem[p.category] = (contagem[p.category] || 0) + 1;
        });

        const cats = Object.keys(contagem).sort(function (a, b) {
            return contagem[b] - contagem[a] || a.localeCompare(b, 'pt-BR');
        });

        if (estado.filtro !== 'Todos' && cats.indexOf(estado.filtro) === -1) {
            estado.filtro = 'Todos';
        }

        els.filtros.textContent = '';
        ['Todos'].concat(cats).forEach(function (c) {
            const b = criar('button', 'aba-btn' + (c === estado.filtro ? ' ativa' : ''), c);
            b.type = 'button';
            b.dataset.cat = c;
            b.setAttribute('aria-pressed', String(c === estado.filtro));
            els.filtros.appendChild(b);
        });

        els.salvos.setAttribute('aria-pressed', String(estado.soSalvos));
        els.salvos.querySelector('.salvos-n').textContent =
            estado.salvos.length ? ' (' + estado.salvos.length + ')' : '';
    }

    function atualizarResumo(n) {
        if (estado.erro || (!estado.posts.length && !estado.carregando)) {
            els.resumo.textContent = '';
            return;
        }
        if (estado.carregando && !estado.posts.length) {
            els.resumo.textContent = 'Carregando…';
            return;
        }

        let t = n + (n === 1 ? ' publicação' : ' publicações');
        if (estado.soSalvos) t += n === 1 ? ' salva' : ' salvas';
        if (estado.filtro !== 'Todos') t += ' em ' + estado.filtro;
        if (estado.termo) t += ' para “' + estado.termo + '”';
        els.resumo.textContent = t;
    }

    function limparFiltros() {
        estado.filtro = 'Todos';
        estado.termo = '';
        estado.soSalvos = false;
        els.busca.value = '';
        construirFiltros();
        renderizar();
    }

    /* ---------- peças reutilizáveis ---------- */

    function criarAvatar(nome, url, classe) {
        const wrap = criar('span', 'avatar' + (classe ? ' ' + classe : ''));

        if (url) {
            const img = criar('img');
            img.src = url;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            img.onerror = function () {
                img.remove();
                wrap.textContent = U.iniciais(nome);
            };
            wrap.appendChild(img);
        } else {
            wrap.textContent = U.iniciais(nome);
        }
        return wrap;
    }

    function linkAutor(authorId, classe, atelierId) {
        const a = criar('a', classe || 'autor-link');
        a.href = urlAutor(authorId, atelierId);
        a.title = 'Ver os trabalhos de ' + nomeDe(authorId);
        a.appendChild(criarAvatar(nomeDe(authorId), identidade(authorId).avatar));
        a.appendChild(criar('span', 'autor-nome', nomeDe(authorId)));
        a.addEventListener('click', function (e) {
            if (!semModificador(e)) return;
            e.preventDefault();
            abrirAutor(authorId, false, atelierId);
        });
        return a;
    }

    function pintarCurtida(btn, c) {
        btn.setAttribute('aria-pressed', String(c.eu));
        btn.querySelector('.acao-n').textContent = c.n > 0 ? String(c.n) : '';
        btn.setAttribute(
            'aria-label',
            (c.eu ? 'Descurtir' : 'Curtir') + (c.n ? ' (' + c.n + ' curtidas)' : '')
        );
    }

    function botaoCurtir(post) {
        const c = estado.curtidas[post.id];
        if (!estado.likesAtivo || !c) return null;

        const b = criar('button', 'acao btn-curtir');
        b.type = 'button';
        b.dataset.like = post.id;
        b.appendChild(svg(ICONES.coracao));
        b.appendChild(criar('span', 'acao-n'));
        pintarCurtida(b, c);

        b.addEventListener('click', function (e) {
            e.stopPropagation();
            alternarCurtida(post, b);
        });
        return b;
    }

    function botaoComentarios(post) {
        const n = estado.ncom[post.id] || 0;
        const b = criar('button', 'acao btn-coment');
        b.type = 'button';
        b.dataset.ncom = post.id;
        b.appendChild(svg(ICONES.comentario));
        b.appendChild(criar('span', 'acao-n', n ? String(n) : ''));
        b.setAttribute('aria-label', n ? n + ' comentários' : 'Comentar');

        b.addEventListener('click', function (e) {
            e.stopPropagation();
            abrirLeitura(post.id, false, true);
        });
        return b;
    }

    function rotuloSalvar(ativo) {
        return ativo ? 'Remover dos salvos' : 'Salvar para ler depois';
    }

    function botaoSalvar(post) {
        const b = criar('button', 'acao btn-salvar');
        const ativo = estado.salvos.indexOf(String(post.id)) !== -1;
        b.type = 'button';
        b.dataset.salvo = post.id;
        b.appendChild(svg(ICONES.salvar));
        b.setAttribute('aria-pressed', String(ativo));
        b.setAttribute('aria-label', rotuloSalvar(ativo));

        b.addEventListener('click', function (e) {
            e.stopPropagation();
            alternarSalvo(post);
        });
        return b;
    }

    function botaoCompartilhar(post) {
        const b = criar('button', 'acao btn-compartilhar');
        b.type = 'button';
        b.appendChild(svg(ICONES.compartilhar));
        b.setAttribute('aria-label', 'Compartilhar');

        b.addEventListener('click', function (e) {
            e.stopPropagation();
            compartilhar(post);
        });
        return b;
    }

    /* Mantém curtir/salvar/comentários iguais em todos os pontos da tela. */
    function sincronizar(id) {
        id = String(id);
        const c = estado.curtidas[id];
        const ativo = estado.salvos.indexOf(id) !== -1;
        const n = estado.ncom[id] || 0;

        todos('[data-like]').forEach(function (b) {
            if (b.dataset.like === id && c) pintarCurtida(b, c);
        });

        todos('[data-salvo]').forEach(function (b) {
            if (b.dataset.salvo !== id) return;
            b.setAttribute('aria-pressed', String(ativo));
            b.setAttribute('aria-label', rotuloSalvar(ativo));
        });

        todos('[data-ncom]').forEach(function (b) {
            if (b.dataset.ncom !== id) return;
            b.querySelector('.acao-n').textContent = n ? String(n) : '';
            b.setAttribute('aria-label', n ? n + ' comentários' : 'Comentar');
        });
    }

    /* ---------- ações ---------- */

    /* Converte uma rejeição (rede caiu no meio) em { error }, para cair no mesmo
       fluxo de erro/rollback e nunca deixar o botão "ocupado" para sempre. */
    function seguro(promessa) {
        return Promise.resolve(promessa).then(null, function (e) {
            return { data: null, error: e || new Error('falha de rede') };
        });
    }

    async function alternarCurtida(post, btn) {
        const c = estado.curtidas[post.id];
        if (!c || c.ocupado) return;

        if (!estado.usuarioId) {
            U.toast('Entre na sua conta para curtir.', true);
            return;
        }

        const quer = !c.eu;
        c.ocupado = true;
        c.eu = quer;
        c.n += quer ? 1 : -1;
        sincronizar(post.id);

        btn.classList.remove('pulsou');
        void btn.offsetWidth;
        if (quer) btn.classList.add('pulsou');

        /* Curtir e "não gostei" não convivem: curtir remove o "não gostei". */
        const d = estado.descurtidas[post.id];
        if (quer && d && d.eu) {
            d.eu = false;
            sincronizarDescurtida(post.id);
            estado.db.from('post_dislikes').delete().eq('post_id', post.id).eq('user_id', estado.usuarioId)
                .then(function () {}, function () {});
        }

        const tabela = estado.db.from('post_likes');
        const r = await seguro(quer
            ? tabela.insert({ post_id: post.id, user_id: estado.usuarioId })
            : tabela.delete().eq('post_id', post.id).eq('user_id', estado.usuarioId));

        const duplicado = quer && r.error && r.error.code === '23505';
        if (r.error && !duplicado) {
            c.eu = !quer;
            c.n += quer ? -1 : 1;
            sincronizar(post.id);
            U.toast('Não foi possível registrar a curtida.', true);
        }

        c.ocupado = false;
    }

    /* ---------- não gostei (só na leitura; a contagem aparece apenas para o autor, em Estatísticas) ---------- */

    async function carregarDescurtida(post) {
        if (!estado.dislikesAtivo || !estado.usuarioId) return;

        const r = await estado.db
            .from('post_dislikes')
            .select('post_id')
            .eq('post_id', post.id)
            .eq('user_id', estado.usuarioId)
            .maybeSingle();

        if (r.error) {
            estado.dislikesAtivo = false;
            console.warn('post_dislikes indisponível:', r.error.message);
            return;
        }

        const c = estado.descurtidas[post.id] || (estado.descurtidas[post.id] = { eu: false, ocupado: false });
        c.eu = !!r.data;
    }

    function pintarDescurtida(btn, c) {
        btn.setAttribute('aria-pressed', String(c.eu));
        const rotulo = c.eu ? 'Remover "não gostei"' : 'Não gostei';
        btn.setAttribute('aria-label', rotulo);
        btn.title = rotulo;
    }

    function sincronizarDescurtida(id) {
        const c = estado.descurtidas[id];
        if (!c) return;
        todos('[data-dislike]').forEach(function (b) {
            if (b.dataset.dislike === String(id)) pintarDescurtida(b, c);
        });
    }

    function botaoDescurtir(post) {
        if (!estado.dislikesAtivo) return null;
        const c = estado.descurtidas[post.id] || (estado.descurtidas[post.id] = { eu: false, ocupado: false });

        const b = criar('button', 'acao btn-descurtir');
        b.type = 'button';
        b.dataset.dislike = post.id;
        b.appendChild(svg(ICONES.descurtir));
        pintarDescurtida(b, c);
        b.addEventListener('click', function (e) {
            e.stopPropagation();
            alternarDescurtida(post, b);
        });
        return b;
    }

    async function alternarDescurtida(post, btn) {
        const c = estado.descurtidas[post.id];
        if (!c || c.ocupado) return;

        if (!estado.usuarioId) {
            U.toast('Entre na sua conta para avaliar.', true);
            return;
        }

        const quer = !c.eu;
        c.ocupado = true;
        c.eu = quer;
        sincronizarDescurtida(post.id);

        /* "Não gostei" remove a curtida */
        const cur = estado.curtidas[post.id];
        if (quer && cur && cur.eu) alternarCurtida(post, btn);

        const tabela = estado.db.from('post_dislikes');
        const r = await seguro(quer
            ? tabela.insert({ post_id: post.id, user_id: estado.usuarioId })
            : tabela.delete().eq('post_id', post.id).eq('user_id', estado.usuarioId));

        if (r.error && !(quer && r.error.code === '23505')) {
            c.eu = !quer;
            sincronizarDescurtida(post.id);
            U.toast('Não foi possível registrar sua avaliação.', true);
        }

        c.ocupado = false;
    }

    /* ---------- visualizações (contadas no servidor: 1 por pessoa a cada 30 min, autor não conta) ---------- */

    function registrarVisualizacao(post) {
        if (!estado.viewsAtivo || !estado.usuarioId) return;
        if (String(post.author_id) === String(estado.usuarioId)) return;

        const chave = 'auloo_visto_' + post.id;
        try {
            if (sessionStorage.getItem(chave)) return;
            sessionStorage.setItem(chave, '1');
        } catch (_) { /* sem sessionStorage: o servidor ainda evita repetição */ }

        estado.db.rpc('registrar_visualizacao', { p_post_id: String(post.id) }).then(function (r) {
            if (r.error) {
                estado.viewsAtivo = false;
                console.warn('Visualização não registrada:', r.error.message);
            }
        }, function () { estado.viewsAtivo = false; });
    }

    /* ---------- denunciar (abre o e-mail do usuário com o texto pronto) ---------- */

    function abrirDenuncia(assunto, linhas) {
        const corpo = linhas.concat([
            '',
            'Motivo da denúncia (descreva com suas palavras):',
            '',
            '',
            '— Enviado pelo Auloo (usuário: ' + (estado.usuarioId || 'não identificado') + ')'
        ]).join('\n');

        U.toast('Abrindo seu e-mail para enviar a denúncia…');
        window.location.href = 'mailto:' + EMAIL_DENUNCIAS +
            '?subject=' + encodeURIComponent(assunto) +
            '&body=' + encodeURIComponent(corpo);
    }

    function denunciarPost(post) {
        abrirDenuncia('Denúncia de publicação: ' + (post.title || 'Sem título'), [
            'Publicação: ' + (post.title || 'Sem título'),
            'Link: ' + location.origin + location.pathname + urlPost(post.id),
            'ID da publicação: ' + post.id,
            'Canal: ' + (post._nomeCanal || 'não informado'),
            'ID do autor: ' + post.author_id
        ]);
    }

    function denunciarCanal(canal, authorId) {
        abrirDenuncia('Denúncia de canal: ' + ((canal && canal.name) || nomeDe(authorId)), [
            'Canal: ' + ((canal && canal.name) || nomeDe(authorId)),
            'Link: ' + location.origin + location.pathname + urlAutor(authorId, canal && canal.id),
            'ID do canal: ' + ((canal && canal.id) || 'não informado'),
            'ID do autor: ' + authorId
        ]);
    }

    function botaoDenunciar(post) {
        const b = criar('button', 'acao btn-denunciar');
        b.type = 'button';
        b.title = 'Denunciar publicação';
        b.setAttribute('aria-label', 'Denunciar publicação');
        b.appendChild(svg(ICONES.bandeira));
        b.addEventListener('click', function (e) {
            e.stopPropagation();
            denunciarPost(post);
        });
        return b;
    }

    /* ---------- seguir canais ---------- */

    async function carregarSeguidores(canal) {
        if (!estado.seguirAtivo || !canal || !canal.id) return null;

        const consultas = [
            estado.db.from('atelier_follows').select('follower_id', { count: 'exact', head: true }).eq('atelier_id', canal.id),
            estado.usuarioId
                ? estado.db.from('atelier_follows').select('follower_id').eq('atelier_id', canal.id).eq('follower_id', estado.usuarioId).maybeSingle()
                : Promise.resolve({ data: null })
        ];
        const res = await Promise.all(consultas);

        if (res[0].error) {
            estado.seguirAtivo = false;
            console.warn('atelier_follows indisponível:', res[0].error.message);
            return null;
        }

        const c = estado.seguindo[canal.id] || (estado.seguindo[canal.id] = { n: 0, eu: false, ocupado: false });
        c.n = res[0].count || 0;
        c.eu = !!(res[1] && res[1].data);
        return c;
    }

    function pintarSeguir(btn, c) {
        btn.classList.toggle('seguindo', c.eu);
        btn.setAttribute('aria-pressed', String(c.eu));
        btn.replaceChildren(svg(c.eu ? ICONES.seguindo : ICONES.seguir), criar('span', null, c.eu ? 'Seguindo' : 'Seguir'));
        btn.title = c.eu ? 'Deixar de seguir' : 'Seguir este canal';
    }

    function sincronizarSeguir(id) {
        const c = estado.seguindo[id];
        if (!c) return;
        todos('[data-seguir]').forEach(function (b) {
            if (b.dataset.seguir === String(id)) pintarSeguir(b, c);
        });
        todos('[data-seguidores]').forEach(function (el) {
            if (el.dataset.seguidores === String(id)) {
                el.textContent = c.n + (c.n === 1 ? ' seguidor' : ' seguidores');
            }
        });
    }

    async function alternarSeguir(canal) {
        const c = estado.seguindo[canal.id];
        if (!c || c.ocupado) return;

        if (!estado.usuarioId) {
            U.toast('Entre na sua conta para seguir.', true);
            return;
        }

        const quer = !c.eu;
        c.ocupado = true;
        c.eu = quer;
        c.n = Math.max(0, c.n + (quer ? 1 : -1));
        sincronizarSeguir(canal.id);

        const tabela = estado.db.from('atelier_follows');
        const r = await seguro(quer
            ? tabela.insert({ atelier_id: canal.id, follower_id: estado.usuarioId })
            : tabela.delete().eq('atelier_id', canal.id).eq('follower_id', estado.usuarioId));

        if (r.error && !(quer && r.error.code === '23505')) {
            c.eu = !quer;
            c.n = Math.max(0, c.n + (quer ? -1 : 1));
            sincronizarSeguir(canal.id);
            U.toast('Não foi possível atualizar o seguir.', true);
        } else if (quer) {
            U.toast('Você agora segue este canal.');
        }

        c.ocupado = false;
    }

    /* Linha "N seguidores · Seguir · Denunciar" do cartão do canal (painel e página do autor) */
    function montarAcoesCanal(canal, authorId) {
        if (!canal || !canal.id) return null;

        const dono = !!estado.usuarioId && String(canal.owner_id) === String(estado.usuarioId);
        const linha = criar('div', 'canal-acoes');

        const contagem = criar('span', 'canal-seguidores');
        contagem.dataset.seguidores = canal.id;
        linha.appendChild(contagem);

        if (!dono) {
            const seg = criar('button', 'btn-seguir');
            seg.type = 'button';
            seg.dataset.seguir = canal.id;
            seg.hidden = true;
            seg.addEventListener('click', function () { alternarSeguir(canal); });
            linha.appendChild(seg);

            const den = criar('button', 'btn-denunciar-canal');
            den.type = 'button';
            den.title = 'Denunciar canal';
            den.setAttribute('aria-label', 'Denunciar canal');
            den.appendChild(svg(ICONES.bandeira));
            den.addEventListener('click', function () { denunciarCanal(canal, authorId); });
            linha.appendChild(den);
        }

        carregarSeguidores(canal).then(function (c) {
            if (!c) {
                linha.remove();
                return;
            }
            todos('[data-seguir]').forEach(function (b) { if (b.dataset.seguir === String(canal.id)) b.hidden = false; });
            sincronizarSeguir(canal.id);
        });

        return linha;
    }

    function alternarSalvo(post) {
        const id = String(post.id);
        const i = estado.salvos.indexOf(id);

        if (i === -1) {
            estado.salvos.push(id);
            U.toast('Salvo para ler depois.');
        } else {
            estado.salvos.splice(i, 1);
        }

        gravarSalvos();
        sincronizar(id);
        construirFiltros();

        if (estado.soSalvos && estado.view === 'lista') renderizar();
    }

    async function compartilhar(post) {
        const url = location.origin + location.pathname + urlPost(post.id);

        if (navigator.share) {
            try {
                await navigator.share({ title: post.title || 'O Mural', url: url });
                return;
            } catch (e) {
                if (e && e.name === 'AbortError') return;
            }
        }

        try {
            await navigator.clipboard.writeText(url);
            U.toast('Link copiado.');
        } catch (_) {
            U.toast('Copie o link na barra de endereço.', true);
        }
    }

    async function excluirPublicacaoAdmin(post, botao) {
        if (!usuarioEhAdmin()) {
            U.toast('Você não tem autorização para excluir publicações.', true);
            return;
        }

        if (!window.confirm('Deseja realmente excluir esta publicação?\n\nEsta ação não poderá ser desfeita.')) {
            return;
        }

        botao.disabled = true;
        botao.setAttribute('aria-busy', 'true');

        try {
            const r = await estado.db.from('posts').delete().eq('id', post.id).select('id');
            if (r.error) throw r.error;
            if (!r.data || !r.data.length) {
                throw new Error('Nenhuma publicação foi excluída. Verifique a política de segurança do Supabase.');
            }

            estado.posts = estado.posts.filter(function (p) { return String(p.id) !== String(post.id); });
            delete estado.indice[String(post.id)];
            todos('.cartao[data-id="' + post.id + '"]').forEach(function (c) { c.remove(); });

            U.toast('Publicação excluída com sucesso.');
            construirFiltros();
            if (estado.view === 'lista') renderizar();
        } catch (e) {
            console.error('Erro ao excluir publicação:', e);
            U.toast('Não foi possível excluir a publicação. Verifique as permissões do Supabase.', true);
            botao.disabled = false;
            botao.removeAttribute('aria-busy');
        }
    }

    /* ---------- cartão ---------- */
    /* Estrutura: .cartao-topo (capa + avatar) / .cartao-titulo /
       .cartao-rodape (.cartao-meta + .cartao-acoes) / .btn-continuar */

    function criarCartao(post) {
        const art = criar('article', 'cartao');
        art.dataset.id = post.id;

        const nome = nomeDe(post.author_id);

        function abrirPost(e) {
            if (!semModificador(e)) return;
            e.preventDefault();
            abrirLeitura(post.id);
        }

        function abrirEscritor(e) {
            if (!semModificador(e)) return;
            e.preventDefault();
            abrirAutor(post.author_id, false, post.atelier_id);
        }

        /* topo: capa + avatar do canal */
        const topo = criar('div', 'cartao-topo');
        const capa = criar('a', 'cartao-capa');
        capa.href = urlPost(post.id);
        capa.tabIndex = -1;
        capa.setAttribute('aria-hidden', 'true');
        if (post.cover_url) {
            montarCapa(capa, post.cover_url, false);
        } else {
            capa.classList.add('sem-capa');
        }
        capa.addEventListener('click', abrirPost);
        topo.appendChild(capa);

        const rotuloCanal = post._nomeCanal ? 'Imagem do canal ' + post._nomeCanal : 'Imagem do canal do Ateliê';
        const av = criar('a', 'cartao-avatar');
        av.href = urlAutor(post.author_id, post.atelier_id);
        av.title = rotuloCanal;
        av.setAttribute('aria-label', rotuloCanal);
        av.appendChild(criarAvatar(nome, post._avatarCanal || ''));
        av.addEventListener('click', abrirEscritor);
        topo.appendChild(av);

        /* título */
        const h = criar('h2', 'cartao-titulo');
        const a = criar('a', null, post.title || 'Sem título');
        a.href = urlPost(post.id);
        a.addEventListener('click', abrirPost);
        h.appendChild(a);

        /* ações */
        const acoes = criar('div', 'cartao-acoes');
        [botaoCurtir(post), botaoDescurtir(post), botaoComentarios(post), botaoSalvar(post)].forEach(function (x) {
            if (x) acoes.appendChild(x);
        });

        const den = botaoDenunciar(post);
        den.classList.add('acao-extremo');
        acoes.appendChild(den);

        if (usuarioEhAdmin()) {
            const btnExcluir = criar('button', 'acao admin-excluir-post');
            btnExcluir.type = 'button';
            btnExcluir.title = 'Excluir publicação';
            btnExcluir.setAttribute('aria-label', 'Excluir publicação');
            btnExcluir.appendChild(svg(ICONES.lixeira));
            btnExcluir.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                excluirPublicacaoAdmin(post, btnExcluir);
            });
            acoes.appendChild(btnExcluir);
        }

        /* rodapé enxuto: curtir, não gostei, comentar, salvar e denunciar (autor, categoria e data ficam na leitura) */
        const rodape = criar('div', 'cartao-rodape simples');
        rodape.appendChild(acoes);

        /* continuar lendo */
        const ler = criar('a', 'btn-continuar');
        ler.href = urlPost(post.id);
        ler.appendChild(criar('span', null, 'Continuar lendo'));
        ler.appendChild(svg(ICONES.seta));
        ler.addEventListener('click', abrirPost);

        art.append(topo, h, rodape, ler);
        return art;
    }

    function estadoVazio(titulo, sub, acao) {
        const e = criar('div', 'mural-estado');
        e.appendChild(criar('p', 'estado-titulo', titulo));
        if (sub) e.appendChild(criar('p', 'estado-sub', sub));
        if (acao) e.appendChild(acao);
        return e;
    }

    function botaoTexto(rotulo, fn, href) {
        const b = criar(href ? 'a' : 'button', 'estado-acao', rotulo);
        if (href) {
            b.href = href;
        } else {
            b.type = 'button';
        }
        if (fn) b.addEventListener('click', fn);
        return b;
    }

    function esqueleto() {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < 3; i++) frag.appendChild(criar('div', 'cartao-skeleton'));
        return frag;
    }

    function renderizar(novos) {
        const feed = els.feed;
        const lista = visiveis(estado.posts);

        atualizarResumo(lista.length);
        feed.classList.remove('vazio');

        if (estado.carregando && !estado.posts.length) {
            feed.textContent = '';
            feed.appendChild(esqueleto());
            feed.setAttribute('aria-busy', 'true');
            atualizarBotaoMais();
            return;
        }

        feed.removeAttribute('aria-busy');

        if (novos && feed.querySelector('.cartao')) {
            const frag = document.createDocumentFragment();
            visiveis(novos).forEach(function (p) { frag.appendChild(criarCartao(p)); });
            feed.appendChild(frag);
        } else {
            feed.textContent = '';

            if (estado.erro) {
                feed.classList.add('vazio');
                feed.appendChild(estadoVazio(
                    'Não foi possível carregar o mural.',
                    'Verifique sua conexão e tente de novo.',
                    botaoTexto('Tentar de novo', function () { carregarPagina(true); })
                ));
            } else if (!estado.posts.length) {
                feed.classList.add('vazio');
                feed.appendChild(estadoVazio(
                    'O Mural está em silêncio…',
                    'Nenhuma publicação por aqui ainda.',
                    botaoTexto('Escrever para a comunidade', null, 'atelie.html')
                ));
            } else if (!lista.length) {
                feed.classList.add('vazio');
                const sub = estado.soSalvos
                    ? 'Você ainda não salvou nada nesta seleção.'
                    : (estado.termo
                        ? 'Nenhum resultado para “' + estado.termo + '”.'
                        : 'Nenhuma publicação nesta categoria.');
                feed.appendChild(estadoVazio('Nada encontrado.', sub, botaoTexto('Limpar filtros', limparFiltros)));
            } else {
                const f = document.createDocumentFragment();
                lista.forEach(function (p) { f.appendChild(criarCartao(p)); });
                feed.appendChild(f);
            }
        }

        atualizarBotaoMais();
    }

    function atualizarBotaoMais() {
        els.mais.hidden = !(estado.temMais && !estado.erro && estado.posts.length);
        const b = els.mais.querySelector('button');
        if (b) b.disabled = estado.carregando;
    }

    /* ---------- painel "Mais sobre o autor" ---------- */

    function sincronizarBotaoAutor() {
        todos('.btn-saiba-autor').forEach(function (b) {
            b.setAttribute('aria-expanded', String(estado.painelAberto));
        });
    }

    function fecharFichaSeAberta() {
        if (!document.body.classList.contains('ficha-aberta')) return;
        const b = document.getElementById('ficha-fechar');
        if (b) b.click();
    }

    function abrirPainel() {
        /* No desktop o painel já está fixo; não há o que abrir. */
        if (mqPainelFixo.matches || !estado.postAtual) return;
        fecharFichaSeAberta();
        els.painel.classList.add('aberto');
        els.autorOverlay.classList.add('ativa');
        els.painelCorpo.scrollTop = 0;
        estado.painelAberto = true;
        sincronizarBotaoAutor();
        els.painelFechar.focus({ preventScroll: true });
    }

    function fecharPainel() {
        const tinhaFoco = els.painel.contains(document.activeElement);
        els.painel.classList.remove('aberto');
        els.autorOverlay.classList.remove('ativa');
        estado.painelAberto = false;
        sincronizarBotaoAutor();
        if (tinhaFoco) {
            const b = document.querySelector('.btn-saiba-autor');
            if (b) b.focus({ preventScroll: true });
        }
    }

    function alternarPainel() {
        if (estado.painelAberto) fecharPainel();
        else abrirPainel();
    }

    function esqueletoPainel() {
        const w = criar('div', 'canal-carregando');
        w.appendChild(criar('div', 'canal-skeleton'));
        w.appendChild(criar('div', 'canal-skeleton'));
        return w;
    }

    /* Busca o canal (ateliê). Com atelierId usa esse canal; sem ele (ou se não existir),
       usa o primeiro canal do escritor. Devolve null se não houver canal ou se a consulta falhar. */
    async function carregarCanalCompleto(authorId, atelierId) {
        const chave = atelierId ? 'a:' + atelierId : 'o:' + authorId;
        if (chave in estado.perfisCanal) return estado.perfisCanal[chave];

        let canal = null;
        try {
            if (atelierId) {
                const r = await estado.db.from('ateliers').select(COLUNAS_CANAL).eq('id', atelierId).maybeSingle();
                if (r.error) throw r.error;
                canal = r.data || null;
            }
            if (!canal && authorId) {
                const r2 = await estado.db
                    .from('ateliers')
                    .select(COLUNAS_CANAL)
                    .eq('owner_id', authorId)
                    .order('created_at', { ascending: true })
                    .limit(1);
                if (r2.error) throw r2.error;
                canal = (r2.data && r2.data[0]) || null;
            }
        } catch (e) {
            console.warn('Não foi possível carregar o canal:', e);
            return null;
        }

        estado.perfisCanal[chave] = canal;
        return canal;
    }

    /* Publicações do canal; sem canal, as do escritor. Reaproveita objetos já carregados. */
    async function postsDoCanal(canal, authorId) {
        let q = estado.db
            .from('posts')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(60);

        q = canal ? q.eq('atelier_id', canal.id) : q.eq('author_id', authorId);

        const r = await q;
        if (r.error) throw r.error;

        /* Só título, data, categoria e trecho são exibidos: não precisa de curtidas/comentários. */
        return (r.data || []).map(function (p) { return achar(p.id) || prepararPost(p); });
    }

    /* Devolve a lista de vídeos, ou null se a consulta falhou. */
    async function carregarVideosCanal(canal) {
        if (!canal) return [];
        try {
            const r = await estado.db
                .from('videos')
                .select('id, title, video_id')
                .eq('atelier_id', canal.id)
                .order('created_at', { ascending: false });
            if (r.error) throw r.error;
            return r.data || [];
        } catch (e) {
            console.warn('Não foi possível carregar os vídeos do canal:', e);
            return null;
        }
    }

    function criarAvatarCanal(nome, url, canal) {
        const av = criar('div', 'atelie-avatar');

        function iniciais() {
            const s = criar('span', 'avatar-iniciais', U.iniciais(nome));
            av.appendChild(s);
        }

        if (!url) {
            iniciais();
            return av;
        }

        const img = criar('img');
        img.src = url;
        img.alt = 'Avatar';
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        if (canal && canal.avatar_url === url) {
            if (canal.avatar_position) img.style.objectPosition = canal.avatar_position;
            if (canal.avatar_zoom) img.style.transform = 'scale(' + canal.avatar_zoom + ')';
        }
        img.onerror = function () {
            img.remove();
            iniciais();
        };
        av.appendChild(img);
        return av;
    }

    /* Cartão do canal: mesmas classes e estrutura do "Meu Ateliê"
       (capa, avatar sobreposto, nome, handle, bio). */
    function montarCartaoCanal(canal, authorId, nivel) {
        const nome = (canal && canal.name) || nomeDe(authorId);
        const cartao = criar('div', 'atelie-conteudo');

        const capaWrap = criar('div', 'atelie-capa-wrapper');
        if (canal && canal.cover_url) {
            const pos = lerPosicao(canal.cover_position);
            const zoom = parseFloat(canal.cover_zoom) || 1;
            const img = criar('img', 'atelie-capa-img');
            img.src = canal.cover_url;
            img.alt = 'Capa do canal';
            img.referrerPolicy = 'no-referrer';
            img.decoding = 'async';
            img.style.objectPosition = pos[0] + '% ' + pos[1] + '%';
            img.style.transformOrigin = pos[0] + '% ' + pos[1] + '%';
            img.style.transform = 'scale(' + zoom + ')';
            img.onerror = function () {
                img.remove();
                capaWrap.style.background = 'var(--vinho)';
            };
            capaWrap.appendChild(img);
        } else {
            capaWrap.style.background = 'var(--vinho)';
        }
        cartao.appendChild(capaWrap);

        const header = criar('div', 'atelie-header');
        const urlAvatar = (canal && canal.avatar_url) || identidade(authorId).avatar;
        header.appendChild(criarAvatarCanal(nome, urlAvatar, canal));

        const info = criar('div', 'atelie-info');
        info.appendChild(criar(nivel === 1 ? 'h1' : 'h2', 'atelie-nome', nome));
        if (canal && canal.handle) info.appendChild(criar('span', 'atelie-handle', '@' + canal.handle));
        if (canal && canal.description) info.appendChild(criar('p', 'atelie-bio', canal.description));
        const acoesCanal = montarAcoesCanal(canal, authorId);
        if (acoesCanal) info.appendChild(acoesCanal);
        header.appendChild(info);

        cartao.appendChild(header);
        return cartao;
    }

    function criarPostCanal(p) {
        const art = criar('article', 'canal-post');
        art.dataset.id = p.id;

        if (p.cover_url) {
            const capa = criar('div', 'canal-post-capa');
            montarCapa(capa, p.cover_url, false);
            art.appendChild(capa);
        }

        const corpo = criar('div', 'canal-post-corpo');

        const meta = criar('div', 'canal-post-meta');
        if (p.category) meta.appendChild(criar('span', 'canal-post-categoria', p.category));
        meta.appendChild(criar('span', null, U.formatarData(p.created_at)));
        corpo.appendChild(meta);

        corpo.appendChild(criar('h3', 'canal-post-titulo', p.title || 'Sem título'));

        const plano = textoPlano(p.content);
        corpo.appendChild(criar('div', 'canal-post-trecho',
            plano.length > 220 ? plano.slice(0, 220).trim() + '…' : plano));

        const rodape = criar('div', 'canal-post-rodape');
        const ler = criar('button', 'canal-post-ler');
        ler.type = 'button';
        ler.appendChild(criar('span', null, 'Ler artigo'));
        ler.appendChild(svg(ICONES.seta));
        ler.addEventListener('click', function () { abrirLeitura(p.id); });
        rodape.appendChild(ler);
        corpo.appendChild(rodape);

        art.appendChild(corpo);
        return art;
    }

    function criarVideoCanal(v) {
        if (!v || !/^[\w-]{11}$/.test(String(v.video_id))) return null;

        const card = criar('article', 'video-card');

        const thumb = criar('a', 'video-thumb');
        thumb.href = 'https://www.youtube.com/watch?v=' + v.video_id;
        thumb.target = '_blank';
        thumb.rel = 'noopener noreferrer';
        thumb.setAttribute('aria-label', 'Assistir: ' + (v.title || 'vídeo'));

        const img = criar('img');
        img.src = 'https://img.youtube.com/vi/' + v.video_id + '/hqdefault.jpg';
        img.alt = v.title || '';
        img.loading = 'lazy';
        thumb.appendChild(img);

        const play = criar('div', 'video-play-icon');
        const icone = svg(ICONES.play);
        icone.setAttribute('fill', 'currentColor');
        play.appendChild(icone);
        thumb.appendChild(play);
        card.appendChild(thumb);

        const info = criar('div', 'video-info');
        const textos = criar('div');
        textos.appendChild(criar('h3', 'video-title', v.title || 'Sem título'));
        textos.appendChild(criar('span', 'video-meta', 'Vídeo Auloo'));
        info.appendChild(textos);
        card.appendChild(info);
        return card;
    }

    function blocoVazioCanal(texto) {
        const v = criar('div', 'canal-vazio');
        v.appendChild(criar('p', null, texto));
        return v;
    }

    /* Perfil completo do canal: cartão + abas "Artigos" e "Vídeos".
       Usado no painel do autor (nivel 2) e na página do escritor (nivel 1). */
    function montarPerfilCanal(canal, authorId, posts, nivel) {
        const wrap = criar('div', 'wrapper-canal perfil-canal');
        wrap.appendChild(montarCartaoCanal(canal, authorId, nivel));

        const abasWrap = criar('div', 'atelie-abas-wrapper');
        const nav = criar('nav', 'atelie-abas');
        nav.setAttribute('aria-label', 'Publicações do canal');

        const abas = [['artigos', 'Artigos'], ['videos', 'Vídeos']];
        abas.forEach(function (par, i) {
            const b = criar('button', 'aba-btn' + (i === 0 ? ' ativa' : ''), par[1]);
            b.type = 'button';
            b.dataset.aba = par[0];
            b.setAttribute('aria-pressed', String(i === 0));
            nav.appendChild(b);
        });
        abasWrap.appendChild(nav);
        wrap.appendChild(abasWrap);

        /* Artigos */
        const secArtigos = criar('section', 'aba-conteudo ativa');
        secArtigos.dataset.painel = 'artigos';
        if (posts.length) {
            const lista = criar('div', 'canal-lista');
            posts.forEach(function (p) { lista.appendChild(criarPostCanal(p)); });
            secArtigos.appendChild(lista);
        } else {
            secArtigos.appendChild(blocoVazioCanal('Este canal ainda não tem publicações.'));
        }
        wrap.appendChild(secArtigos);

        /* Vídeos (carregados na primeira vez que a aba é aberta) */
        const secVideos = criar('section', 'aba-conteudo');
        secVideos.dataset.painel = 'videos';
        wrap.appendChild(secVideos);

        let videosCarregados = false;

        function carregarVideos() {
            if (videosCarregados) return;
            videosCarregados = true;
            secVideos.replaceChildren(esqueletoPainel());

            carregarVideosCanal(canal).then(function (lista) {
                secVideos.replaceChildren();
                if (lista === null) {
                    videosCarregados = false;
                    secVideos.appendChild(blocoVazioCanal('Não foi possível carregar os vídeos.'));
                    return;
                }
                const cards = lista.map(criarVideoCanal).filter(Boolean);
                if (!cards.length) {
                    secVideos.appendChild(blocoVazioCanal('Este canal ainda não tem vídeos.'));
                    return;
                }
                const grade = criar('div', 'video-grid');
                cards.forEach(function (c) { grade.appendChild(c); });
                secVideos.appendChild(grade);
            });
        }

        nav.addEventListener('click', function (e) {
            const b = e.target.closest('button[data-aba]');
            if (!b) return;
            const alvo = b.dataset.aba;

            todos_do(nav, 'button[data-aba]').forEach(function (x) {
                const ativa = x === b;
                x.classList.toggle('ativa', ativa);
                x.setAttribute('aria-pressed', String(ativa));
            });
            secArtigos.classList.toggle('ativa', alvo === 'artigos');
            secVideos.classList.toggle('ativa', alvo === 'videos');

            if (alvo === 'videos') carregarVideos();
        });

        return wrap;
    }

    function todos_do(raiz, seletor) {
        return Array.prototype.slice.call(raiz.querySelectorAll(seletor));
    }

    async function carregarPainelAutor(post, token) {
        let canal = null;
        let lista = [];
        let falhou = false;

        try {
            canal = await carregarCanalCompleto(post.author_id, post.atelier_id);
            lista = await postsDoCanal(canal, post.author_id);
        } catch (e) {
            console.warn('Não foi possível carregar o painel do autor:', e);
            falhou = true;
        }

        /* Uma navegação mais recente invalida esta resposta atrasada. */
        if (token !== estado.leituraToken) return;

        if (falhou) {
            els.painelCorpo.replaceChildren(estadoVazio(
                'Não foi possível carregar o autor.',
                'Verifique sua conexão e tente de novo.',
                botaoTexto('Tentar de novo', function () {
                    els.painelCorpo.replaceChildren(esqueletoPainel());
                    carregarPainelAutor(post, token);
                })
            ));
            return;
        }

        els.painelCorpo.replaceChildren(montarPerfilCanal(canal, post.author_id, lista, 2));
    }

    /* ---------- navegação entre telas ---------- */

    function entrarVista(tipo) {
        if (estado.view === 'lista') estado.scrollLista = els.main.scrollTop;

        estado.view = tipo;
        document.body.classList.add('mural-lendo');

        /* O painel do autor só existe no modo leitura. */
        const leitura = tipo === 'leitura';
        document.body.classList.toggle('mural-com-autor', leitura);
        fecharPainel();
        els.painelCorpo.replaceChildren();
        if (leitura) els.painelCorpo.appendChild(esqueletoPainel());

        els.coluna.hidden = true;
        els.vista.hidden = false;
        els.vista.dataset.tipo = tipo;
        els.vista.textContent = '';
        els.voltarNav.hidden = false;
        els.main.scrollTop = 0;
    }

    function mostrarLista() {
        estado.leituraToken++;
        estado.view = 'lista';
        estado.postAtual = null;

        document.body.classList.remove('mural-lendo', 'mural-com-autor');
        fecharPainel();
        els.painelCorpo.replaceChildren();

        els.vista.hidden = true;
        els.vista.textContent = '';
        delete els.vista.dataset.tipo;
        els.voltarNav.hidden = true;
        els.coluna.hidden = false;

        document.title = 'O Mural | Auloo';
        els.main.scrollTop = estado.scrollLista || 0;
    }

    function voltar() {
        if (history.state && history.state.interno) {
            history.back();
        } else {
            history.pushState({ mural: 'lista', interno: true }, '', location.pathname);
            mostrarLista();
        }
    }

    function empurrar(url) {
        history.pushState({ mural: 'vista', interno: true }, '', url);
    }

    function rotear() {
        const p = param('post');
        const a = param('autor');

        if (p) {
            abrirLeitura(p, true);
        } else if (a) {
            abrirAutor(a, true, param('canal'));
        } else {
            mostrarLista();
        }
    }

    /* ---------- leitura ---------- */

    async function abrirLeitura(id, semHistorico, irParaComentarios) {
        entrarVista('leitura');
        const token = ++estado.leituraToken;
        let post = achar(id);

        if (!post) {
            els.vista.appendChild(criar('div', 'leitura-skeleton'));

            try {
                const r = await estado.db.from('posts').select('*').eq('id', id).maybeSingle();
                if (r && r.data) {
                    post = prepararPost(r.data);
                    await carregarExtras([post]);
                }
            } catch (e) {
                console.error('Erro ao abrir publicação:', e);
            }

            /* Uma navegação mais recente invalida esta resposta atrasada. */
            if (token !== estado.leituraToken) return;
        }

        if (!semHistorico) empurrar(urlPost(id));

        els.vista.replaceChildren();

        if (!post) {
            document.body.classList.remove('mural-com-autor');
            els.painelCorpo.replaceChildren();
            els.vista.appendChild(estadoVazio(
                'Publicação não encontrada.',
                'Ela pode ter sido removida ou o link está incorreto.',
                botaoTexto('Voltar ao Mural', voltar)
            ));
            return;
        }

        estado.postAtual = post;
        document.title = (post.title || 'Publicação') + ' | O Mural';
        desenharLeitura(post);

        if (irParaComentarios) {
            requestAnimationFrame(function () {
                if (token !== estado.leituraToken) return;
                const alvo = document.getElementById('comentarios');
                if (alvo) alvo.scrollIntoView({ block: 'start' });
            });
        }
    }

    function desenharLeitura(post) {
        els.vista.replaceChildren();
        const painel = criar('div', 'leitura-inline');

        if (post.cover_url) {
            const capa = criar('div', 'leitura-capa');
            montarCapa(capa, post.cover_url, true);
            painel.appendChild(capa);
        }

        painel.appendChild(criar('h1', 'leitura-titulo', post.title || 'Sem título'));

        const meta = criar('div', 'leitura-meta');
        meta.appendChild(criar('span', null, post.category || 'Geral'));
        meta.appendChild(criar('span', null, dataLonga(post.created_at)));
        meta.appendChild(criar('span', null, post._min + ' min de leitura'));
        painel.appendChild(meta);

        const autor = criar('div', 'leitura-autor');
        autor.appendChild(linkAutor(post.author_id, 'autor-link grande', post.atelier_id));
        painel.appendChild(autor);

        const corpo = criar('div', 'leitura-corpo');
        corpo.innerHTML = U.sanitizarHtml(post.content || '');

        corpo.querySelectorAll('a[href]').forEach(function (a) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer nofollow';
        });
        corpo.querySelectorAll('img').forEach(function (im) { im.loading = 'lazy'; });
        painel.appendChild(corpo);

        const fim = criar('div', 'leitura-fim');
        const acoes = criar('div', 'leitura-fim-acoes');

        [
            [botaoCurtir(post), 'Curtir'],
            [botaoDescurtir(post), 'Não gostei'],
            [botaoSalvar(post), 'Salvar'],
            [botaoCompartilhar(post), 'Compartilhar'],
            [botaoDenunciar(post), 'Denunciar']
        ].forEach(function (par) {
            if (!par[0]) return;
            par[0].classList.add('grande');
            par[0].appendChild(criar('span', 'acao-rotulo', par[1]));
            acoes.appendChild(par[0]);
        });

        /* Só aparece abaixo de 1367px (no desktop o painel já está sempre aberto; ver canal.css). */
        const btnAutor = criar('button', 'acao grande btn-saiba-autor');
        btnAutor.type = 'button';
        btnAutor.setAttribute('aria-controls', 'painel-autor');
        btnAutor.setAttribute('aria-expanded', String(estado.painelAberto));
        btnAutor.appendChild(svg(ICONES.autor));
        btnAutor.appendChild(criar('span', 'acao-rotulo', 'Saiba mais sobre o autor'));
        btnAutor.addEventListener('click', function (e) {
            e.stopPropagation();
            alternarPainel();
        });
        acoes.appendChild(btnAutor);

        fim.appendChild(acoes);
        painel.appendChild(fim);
        els.vista.appendChild(painel);

        els.vista.appendChild(secaoComentarios(post));

        els.main.scrollTop = 0;

        carregarPainelAutor(post, estado.leituraToken);
        registrarVisualizacao(post);
        carregarDescurtida(post).then(function () {
            if (!estado.dislikesAtivo) {
                todos('[data-dislike]').forEach(function (b) { b.remove(); });
                return;
            }
            sincronizarDescurtida(post.id);
        });
        if (estado.comentariosAtivo) carregarComentarios(post);
    }

    /* ---------- página do escritor (perfil do canal, igual ao Meu Ateliê) ---------- */

    async function abrirAutor(authorId, semHistorico, atelierId) {
        entrarVista('autor');
        const token = ++estado.leituraToken;
        els.vista.appendChild(criar('div', 'leitura-skeleton'));

        let canal = null;
        let lista;
        try {
            await resolverIdentidades([authorId]);
            canal = await carregarCanalCompleto(authorId, atelierId);
            lista = await postsDoCanal(canal, authorId);
        } catch (e) {
            console.error('Erro ao abrir escritor:', e);
            if (token !== estado.leituraToken) return;
            els.vista.replaceChildren(estadoVazio(
                'Não foi possível carregar este escritor.',
                'Verifique sua conexão e tente de novo.',
                botaoTexto('Voltar ao Mural', voltar)
            ));
            return;
        }

        if (token !== estado.leituraToken) return;
        if (!semHistorico) empurrar(urlAutor(authorId, atelierId));

        const nome = (canal && canal.name) || nomeDe(authorId);
        document.title = nome + ' | O Mural';

        els.vista.replaceChildren(montarPerfilCanal(canal, authorId, lista, 1));
        els.main.scrollTop = 0;
    }

    /* ---------- comentários ---------- */

    function secaoComentarios(post) {
        const sec = criar('section', 'bloco bloco-comentarios');
        sec.id = 'comentarios';

        const cab = criar('div', 'bloco-cabecalho');
        const h = criar('h2', 'bloco-titulo', 'Comentários');
        const n = criar('span', 'bloco-n');
        n.id = 'comentarios-n';
        h.appendChild(n);
        cab.appendChild(h);
        sec.appendChild(cab);

        if (!estado.comentariosAtivo) {
            sec.appendChild(criar('p', 'bloco-vazio', 'Os comentários estão indisponíveis no momento.'));

            /* Detalhes técnicos só para a administração. */
            if (usuarioEhAdmin()) {
                sec.appendChild(criar('p', 'bloco-dica', 'Verifique a tabela post_comments e suas políticas no Supabase.'));
                if (estado.msgComentarios) sec.appendChild(criar('code', 'bloco-erro', estado.msgComentarios));
            }
            return sec;
        }

        if (estado.usuarioId) {
            const form = criar('form', 'comentar-form');
            form.noValidate = true;

            const ta = criar('textarea');
            ta.id = 'comentar-texto';
            ta.rows = 3;
            ta.maxLength = MAX_COMENTARIO;
            ta.placeholder = 'Escreva um comentário…';
            ta.setAttribute('aria-label', 'Escreva um comentário');

            const rod = criar('div', 'comentar-rodape');
            const cont = criar('span', 'comentar-contador', '0/' + MAX_COMENTARIO);
            const env = criar('button', 'btn-comentar', 'Comentar');
            env.type = 'submit';
            env.disabled = true;

            rod.append(cont, env);
            form.append(ta, rod);

            ta.addEventListener('input', function () {
                cont.textContent = ta.value.length + '/' + MAX_COMENTARIO;
                env.disabled = !ta.value.trim();
                ta.style.height = 'auto';
                ta.style.height = Math.min(ta.scrollHeight, 240) + 'px';
            });

            form.addEventListener('submit', function (e) {
                e.preventDefault();
                enviarComentario(post, ta, env, cont);
            });

            sec.appendChild(form);
        } else {
            sec.appendChild(criar('p', 'comentar-aviso', 'Entre na sua conta para comentar.'));
        }

        const lista = criar('div', 'comentarios-lista');
        lista.id = 'comentarios-lista';
        lista.appendChild(criar('p', 'bloco-vazio', 'Carregando comentários…'));
        sec.appendChild(lista);

        return sec;
    }

    function postAindaAberto(post) {
        return estado.postAtual && String(estado.postAtual.id) === String(post.id);
    }

    async function carregarComentarios(post) {
        if (!document.getElementById('comentarios-lista')) return;

        const r = await estado.db
            .from('post_comments')
            .select('id, post_id, user_id, content, created_at')
            .eq('post_id', post.id)
            .order('created_at', { ascending: true });

        if (!postAindaAberto(post)) return;

        if (r.error) {
            estado.comentariosAtivo = false;
            estado.msgComentarios = r.error.message || '';
            const sec = document.getElementById('comentarios');
            if (sec) sec.replaceWith(secaoComentarios(post));
            return;
        }

        const dados = r.data || [];
        await resolverIdentidades(dados.map(function (c) { return c.user_id; }));

        if (!postAindaAberto(post)) return;

        estado.ncom[post.id] = dados.length;
        sincronizar(post.id);
        desenharComentarios(post, dados);
    }

    function criarComentario(post, c) {
        const nome = nomeDe(c.user_id);
        const item = criar('article', 'comentario');
        item.appendChild(criarAvatar(nome, identidade(c.user_id).avatar));

        const corpo = criar('div', 'comentario-corpo');
        const topo = criar('div', 'comentario-topo');
        topo.appendChild(criar('strong', null, nome));

        if (post.author_id && c.user_id === post.author_id) {
            topo.appendChild(criar('span', 'selo-autor', 'Autor'));
        }

        const t = criar('time', null, tempoRelativo(c.created_at));
        if (c.created_at) t.title = new Date(c.created_at).toLocaleString('pt-BR');
        topo.appendChild(t);

        corpo.appendChild(topo);
        corpo.appendChild(criar('p', 'comentario-texto', c.content));
        item.appendChild(corpo);

        if (c.user_id === estado.usuarioId) {
            const del = criar('button', 'btn-apagar', 'Apagar');
            del.type = 'button';

            let armado = false;
            let timer = null;

            del.addEventListener('click', async function () {
                /* Primeiro clique arma; o segundo confirma. */
                if (!armado) {
                    armado = true;
                    del.textContent = 'Confirmar?';
                    del.classList.add('armado');
                    timer = setTimeout(function () {
                        armado = false;
                        del.textContent = 'Apagar';
                        del.classList.remove('armado');
                    }, 3500);
                    return;
                }

                clearTimeout(timer);
                del.disabled = true;

                const r = await estado.db
                    .from('post_comments')
                    .delete()
                    .eq('id', c.id)
                    .eq('user_id', estado.usuarioId);

                if (r.error) {
                    del.disabled = false;
                    U.toast('Não foi possível apagar.', true);
                    return;
                }
                carregarComentarios(post);
            });

            item.appendChild(del);
        }

        return item;
    }

    function desenharComentarios(post, dados) {
        const lista = document.getElementById('comentarios-lista');
        const n = document.getElementById('comentarios-n');
        if (!lista) return;

        if (n) n.textContent = dados.length ? String(dados.length) : '';
        lista.textContent = '';

        if (!dados.length) {
            lista.appendChild(criar('p', 'bloco-vazio', 'Ainda não há comentários. Seja o primeiro a comentar.'));
            return;
        }

        dados.forEach(function (c) { lista.appendChild(criarComentario(post, c)); });
    }

    async function enviarComentario(post, ta, env, cont) {
        const texto = ta.value.trim();
        if (!texto || env.disabled) return;

        env.disabled = true;
        env.textContent = 'Enviando…';

        const r = await seguro(estado.db.from('post_comments').insert({
            post_id: post.id,
            user_id: estado.usuarioId,
            content: texto.slice(0, MAX_COMENTARIO)
        }));

        env.textContent = 'Comentar';

        if (r.error) {
            env.disabled = false;
            U.toast('Não foi possível enviar o comentário.', true);
            return;
        }

        ta.value = '';
        ta.style.height = 'auto';
        cont.textContent = '0/' + MAX_COMENTARIO;

        await carregarComentarios(post);
    }

    /* ---------- seletor "Ordenar por" com visual próprio ----------
       O <select> continua sendo a fonte do valor (e do evento "change"); a lista
       nativa do navegador não aceita CSS, então ela é substituída por esta. */
    function melhorarOrdem() {
        const sel = els.ordem;
        const rotulo = sel.closest('.mural-ordem');
        if (!rotulo || rotulo.dataset.melhorado) return;
        rotulo.dataset.melhorado = '1';
        rotulo.style.display = 'none';

        const wrap = criar('div', 'ordem-menu');
        const btn = criar('button', 'ordem-btn');
        btn.type = 'button';
        btn.setAttribute('aria-haspopup', 'listbox');
        btn.setAttribute('aria-expanded', 'false');
        const textoBtn = criar('span', 'ordem-texto');
        btn.appendChild(textoBtn);
        const seta = svg('M6 9l6 6 6-6');
        seta.classList.add('ordem-seta');
        btn.appendChild(seta);

        const lista = criar('ul', 'ordem-lista');
        lista.setAttribute('role', 'listbox');
        lista.hidden = true;

        const itens = Array.prototype.map.call(sel.options, function (op) {
            const li = criar('li', 'ordem-item', op.textContent);
            li.setAttribute('role', 'option');
            li.tabIndex = -1;
            li.dataset.valor = op.value;
            lista.appendChild(li);
            return li;
        });

        function marcar() {
            itens.forEach(function (li) {
                const ativo = li.dataset.valor === sel.value;
                li.classList.toggle('ativo', ativo);
                li.setAttribute('aria-selected', String(ativo));
                if (ativo) textoBtn.textContent = li.textContent;
            });
        }

        function abrir() {
            lista.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            const atual = itens.filter(function (li) { return li.classList.contains('ativo'); })[0] || itens[0];
            if (atual) atual.focus({ preventScroll: true });
        }

        function fechar(devolverFoco) {
            if (lista.hidden) return;
            lista.hidden = true;
            btn.setAttribute('aria-expanded', 'false');
            if (devolverFoco) btn.focus({ preventScroll: true });
        }

        function escolher(li) {
            if (li.dataset.valor !== sel.value) {
                sel.value = li.dataset.valor;
                sel.dispatchEvent(new Event('change', { bubbles: true }));
            }
            marcar();
            fechar(true);
        }

        btn.addEventListener('click', function () {
            if (lista.hidden) abrir();
            else fechar(false);
        });

        btn.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                abrir();
            }
        });

        lista.addEventListener('click', function (e) {
            const li = e.target.closest('.ordem-item');
            if (li) escolher(li);
        });

        lista.addEventListener('keydown', function (e) {
            const i = itens.indexOf(document.activeElement);
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                itens[Math.min(i + 1, itens.length - 1)].focus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                itens[Math.max(i - 1, 0)].focus();
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (i >= 0) escolher(itens[i]);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                fechar(true);
            } else if (e.key === 'Tab') {
                fechar(false);
            }
        });

        document.addEventListener('click', function (e) {
            if (!wrap.contains(e.target)) fechar(false);
        });

        wrap.append(btn, lista);
        rotulo.parentNode.insertBefore(wrap, rotulo.nextSibling);
        marcar();
    }

    /* ---------- controles ---------- */

    function ligarControles() {
        melhorarOrdem();

        els.filtros.addEventListener('click', function (e) {
            const b = e.target.closest('button[data-cat]');
            if (!b) return;
            estado.filtro = b.dataset.cat;
            construirFiltros();
            renderizar();
        });

        const aplicarBusca = U.debounce(function () {
            estado.termo = els.busca.value.trim();
            renderizar();
        }, 250);

        els.busca.addEventListener('input', aplicarBusca);
        els.busca.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && els.busca.value) {
                els.busca.value = '';
                aplicarBusca();
            }
        });

        els.ordem.addEventListener('change', function () {
            estado.ordem = els.ordem.value;
            renderizar();
        });

        els.salvos.addEventListener('click', function () {
            estado.soSalvos = !estado.soSalvos;
            construirFiltros();
            renderizar();
        });

        els.mais.querySelector('button').addEventListener('click', function () {
            carregarPagina(false);
        });

        els.voltarNav.addEventListener('click', voltar);

        /* Painel do autor: fechar pelo X ou clicando no fundo escurecido. */
        els.painelFechar.addEventListener('click', fecharPainel);
        els.autorOverlay.addEventListener('click', fecharPainel);

        /* Ao cruzar o breakpoint do desktop, volta ao estado padrão de cada modo. */
        if (mqPainelFixo.addEventListener) mqPainelFixo.addEventListener('change', fecharPainel);
        else if (mqPainelFixo.addListener) mqPainelFixo.addListener(fecharPainel);

        /* Captura o Esc antes de a ficha do leitor se fechar, para não sair da leitura junto. */
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') estado.fichaNoEsc = document.body.classList.contains('ficha-aberta');
        }, true);

        document.addEventListener('keydown', function (e) {
            if (e.key !== 'Escape' || estado.fichaNoEsc) return;

            /* Esc fecha primeiro o painel do autor (quando é uma gaveta). */
            if (estado.painelAberto) {
                fecharPainel();
                return;
            }

            if (estado.view === 'lista') return;
            const t = e.target;
            if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT')) return;
            voltar();
        });

        window.addEventListener('popstate', rotear);

        window.addEventListener('pageshow', function (e) {
            if (e.persisted && estado.view === 'lista') carregarPagina(true);
        });
    }

    async function iniciar() {
        els.main = document.getElementById('mural-main');
        els.coluna = document.getElementById('mural-lista');
        els.vista = document.getElementById('mural-leitor');
        els.feed = document.getElementById('mural-feed');
        els.filtros = document.getElementById('mural-filtros');
        els.busca = document.getElementById('mural-busca');
        els.resumo = document.getElementById('mural-resumo');
        els.mais = document.getElementById('mural-mais');
        els.ordem = document.getElementById('mural-ordem');
        els.salvos = document.getElementById('mural-salvos');
        els.voltarNav = document.getElementById('btn-voltar-nav');
        els.painel = document.getElementById('painel-autor');
        els.painelCorpo = document.getElementById('painel-autor-corpo');
        els.painelFechar = document.getElementById('painel-autor-fechar');
        els.autorOverlay = document.getElementById('autor-overlay');

        for (const k in els) {
            if (!els[k]) {
                console.error('mural.js: elemento ausente: ' + k);
                return;
            }
        }

        if (!U) {
            console.error('mural.js: utils.js não foi carregado.');
            return;
        }

        estado.salvos = lerSalvos();
        estado.db = await aguardarDb();

        if (!estado.db) {
            console.error('mural.js: Supabase não carregado.');
            estado.erro = true;
            renderizar();
            return;
        }

        try {
            const s = await estado.db.auth.getSession();
            const u = s && s.data && s.data.session ? s.data.session.user : null;

            if (u) {
                const m = u.user_metadata || {};
                estado.usuarioId = u.id;
                estado.usuarioEmail = String(u.email || '').trim().toLowerCase();
                estado.usuarioNome = m.full_name || m.name || '';
                estado.usuarioFoto = m.avatar_url || m.picture || '';
            }
        } catch (_) {
            estado.usuarioId = null;
            estado.usuarioEmail = '';
        }

        ligarControles();
        history.replaceState({ mural: 'entrada', interno: false }, '', location.href);

        if (param('post') || param('autor')) {
            /* A lista carrega por baixo, para o botão Voltar funcionar. */
            const listaPronta = carregarPagina(true);
            rotear();
            await listaPronta;
        } else {
            await carregarPagina(true);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar);
    } else {
        iniciar();
    }
})();

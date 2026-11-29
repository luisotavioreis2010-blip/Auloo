/* ============================================================
   AULOO — LUZ DO SITE (botão de luz na navbar + fundo estrelado)
   Arquivo: assets/js/leitura-noturna.js
   Usado em: estante.html, comunidade.html e atelie.html (fim do <body>).

   - O botão de luz (cubo 3D, sem rótulo) fica na navbar.
   - Apagada (PADRÃO): html.luz-apagada, com o céu estrelado no fundo
     principal da página (menos a sidebar). Acesa: site normal.
   - Carregue no <head> para não piscar claro antes de escurecer.
   - A escolha fica salva no navegador e vale para todas as páginas.
   - O CSS (assets/css/leitura-noturna.css) é carregado por este script.
   ============================================================ */
(function () {
    'use strict';

    if (window.AulooLuzLeitura) return;

    const CHAVE = 'auloo_luz_site';
    const FACES = ['top', 'bottom', 'front', 'back', 'left', 'right'];
    const script = document.currentScript;

    function injetarCss() {
        if (document.getElementById('leitura-noturna-css')) return;

        let href = 'assets/css/leitura-noturna.css';
        try {
            if (script && script.src) {
                const u = new URL('../css/leitura-noturna.css', script.src);
                u.search = new URL(script.src).search;
                href = u.href;
            }
        } catch (_) { /* usa o caminho padrão */ }

        const l = document.createElement('link');
        l.id = 'leitura-noturna-css';
        l.rel = 'stylesheet';
        l.href = href;
        document.head.appendChild(l);
    }

    function lerPreferencia() {
        try { return localStorage.getItem(CHAVE) === 'on'; } catch (_) { return false; }
    }

    function gravarPreferencia(ligada) {
        try { localStorage.setItem(CHAVE, ligada ? 'on' : 'off'); } catch (_) { /* sem armazenamento */ }
    }

    /* Gerador pseudoaleatório com semente: o céu é sempre o mesmo, sem lista fixa gigante. */
    function gerador(semente) {
        let a = semente >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function estrelas(qtd, semente) {
        const rnd = gerador(semente);
        const lista = [];
        for (let i = 0; i < qtd; i++) {
            lista.push(Math.floor(rnd() * 2600) + 'px ' + Math.floor(rnd() * 2000) + 'px #fff');
        }
        return lista.join(',');
    }

    function criarCeu() {
        const ceu = document.createElement('div');
        ceu.className = 'ceu-leitura';
        ceu.setAttribute('aria-hidden', 'true');

        [['e1', 700, 11], ['e2', 160, 22], ['e3', 80, 33]].forEach(function (c) {
            const camada = document.createElement('div');
            camada.className = 'ceu-estrelas ' + c[0];
            camada.style.setProperty('--estrelas', estrelas(c[1], c[2]));
            ceu.appendChild(camada);
        });
        return ceu;
    }

    function criarLampada() {
        const rotulo = document.createElement('label');
        rotulo.className = 'lampada';
        rotulo.title = 'Luz';

        const entrada = document.createElement('input');
        entrada.type = 'checkbox';
        entrada.checked = true;
        entrada.setAttribute('aria-label', 'Luz do site (apague para ver o fundo estrelado)');
        rotulo.appendChild(entrada);

        const bloco = document.createElement('div');
        bloco.className = 'lamp-block';
        FACES.forEach(function (nome) {
            const face = document.createElement('div');
            face.className = 'face ' + nome;
            for (let i = 0; i < 16; i++) face.appendChild(document.createElement('div'));
            bloco.appendChild(face);
        });
        rotulo.appendChild(bloco);

        return { rotulo: rotulo, entrada: entrada };
    }

    /* Roda já no <head>: evita o flash de página clara antes do escuro. */
    function aplicarCedo() {
        document.documentElement.classList.toggle('luz-apagada', !lerPreferencia());
        injetarCss();
        const critico = document.createElement('style');
        critico.textContent = 'html.luz-apagada,html.luz-apagada body{background:#090a0f}';
        document.head.appendChild(critico);
    }

    function iniciar() {
        const principal = document.querySelector('.main-mural, .atelie-main, .dashboard-main');
        const navbar = document.querySelector('.navbar');
        if (!principal || !navbar || !document.body) return;

        /* O céu fica logo antes do <main>: o conteúdo (posicionado depois) pinta por cima. */
        principal.parentNode.insertBefore(criarCeu(), principal);

        const lampada = criarLampada();
        const alvo = navbar.querySelector('.navbar-right') || navbar;
        alvo.insertBefore(lampada.rotulo, alvo.firstChild);

        function aplicar(ligada) {
            lampada.entrada.checked = ligada;
            lampada.rotulo.title = ligada ? 'Luz acesa' : 'Luz apagada';
            document.documentElement.classList.toggle('luz-apagada', !ligada);
        }

        aplicar(lerPreferencia());

        lampada.entrada.addEventListener('change', function () {
            gravarPreferencia(lampada.entrada.checked);
            aplicar(lampada.entrada.checked);
        });

        window.AulooLuzLeitura = { aplicar: aplicar };
    }

    aplicarCedo();

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar, { once: true });
    } else {
        iniciar();
    }
})();
/* ============================================================
   AULOO — SISTEMA DE RESPONSIVIDADE ADAPTATIVA (v2)
   Arquivo: assets/js/responsividade.js

   Objetivo:
   - Medir o espaço REAL de cada área.
   - Reagir à abertura de painéis e gavetas.
   - Não depender exclusivamente da largura da janela.
   - Não interferir nos eventos dos menus já existentes.
   - Atualizar somente quando a faixa de espaço mudar.

   ============================================================ */

(function () {
    'use strict';

    if (window.AulooResponsividade) return;

    const SELECTORES = [
        '.main-mural',
        '.mural-coluna',
        '.atelie-main',
        '.dashboard-main',
        '.estante-main',
        '.estante-conteudo',
        '[data-auloo-adaptativo]'
    ];

    const FAIXAS = {
        compacto: 0,
        intermediario: 560,
        amplo: 820,
        extra: 1180
    };

    const observados = new WeakSet();
    const elementos = new Set();

    let observer = null;
    let mutationObserver = null;
    let inicializado = false;
    let agendamento = false;

    function obterFaixa(largura) {
        if (largura < FAIXAS.intermediario) return 'compacto';
        if (largura < FAIXAS.amplo) return 'intermediario';
        if (largura < FAIXAS.extra) return 'amplo';
        return 'extra';
    }

    function atualizarElemento(elemento, largura) {
        if (!elemento || !elemento.isConnected) return;

        const larguraUtil = Math.max(0, Math.round(largura));
        const faixa = obterFaixa(larguraUtil);

        if (elemento.dataset.aulooSpace !== faixa) {
            elemento.dataset.aulooSpace = faixa;
        }

        const valorAtual = elemento.style.getPropertyValue('--auloo-container-w');
        const novoValor = larguraUtil + 'px';

        if (valorAtual !== novoValor) {
            elemento.style.setProperty('--auloo-container-w', novoValor);
        }

        elemento.classList.add('auloo-adaptativo');
    }

    function observarElemento(elemento) {
        if (!elemento || observados.has(elemento)) return;

        observados.add(elemento);
        elementos.add(elemento);

        if (observer) {
            observer.observe(elemento);
        } else {
            atualizarElemento(elemento, elemento.getBoundingClientRect().width);
        }
    }

    function localizarAreas() {
        SELECTORES.forEach(function (seletor) {
            document.querySelectorAll(seletor).forEach(observarElemento);
        });
    }

    function limparElementosRemovidos() {
        elementos.forEach(function (elemento) {
            if (!elemento.isConnected) {
                elementos.delete(elemento);
            }
        });
    }

    function agendarBusca() {
        if (agendamento) return;

        agendamento = true;

        requestAnimationFrame(function () {
            agendamento = false;
            localizarAreas();
            limparElementosRemovidos();
        });
    }

    function iniciar() {
        if (inicializado || !document.body) return;

        inicializado = true;

        if ('ResizeObserver' in window) {
            observer = new ResizeObserver(function (entradas) {
                entradas.forEach(function (entrada) {
                    atualizarElemento(
                        entrada.target,
                        entrada.contentRect.width
                    );
                });
            });
        }

        localizarAreas();

        /*
         * Detecta áreas que aparecem depois do carregamento:
         * abas, painéis, conteúdo carregado e componentes dinâmicos.
         */
        if ('MutationObserver' in window) {
            mutationObserver = new MutationObserver(function (mutacoes) {
                let precisaBuscar = false;

                mutacoes.forEach(function (mutacao) {
                    if (mutacao.type === 'childList' && mutacao.addedNodes.length) {
                        precisaBuscar = true;
                    }
                });

                if (precisaBuscar) agendarBusca();
            });

            mutationObserver.observe(document.body, {
                childList: true,
                subtree: true
            });
        }

        window.addEventListener('resize', agendarBusca, { passive: true });

        document.addEventListener('transitionend', function (evento) {
            if (
                evento.target.matches &&
                evento.target.matches(
                    '.sidebar, .sidebar-perfil, .atelie-gaveta, .gaveta-overlay, .painel-autor'
                )
            ) {
                agendarBusca();
            }
        });

        window.addEventListener('pageshow', agendarBusca);

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) agendarBusca();
        });

    }

    window.AulooResponsividade = {
        atualizar: agendarBusca,

        medir: function (elemento) {
            if (!elemento) return null;

            return {
                largura: Math.round(elemento.getBoundingClientRect().width),
                faixa: obterFaixa(elemento.getBoundingClientRect().width)
            };
        },

        iniciar: iniciar
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar, { once: true });
    } else {
        iniciar();
    }
})();
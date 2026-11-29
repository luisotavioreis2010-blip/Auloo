/* ==============================================
   CONFIG.JS - v3 (inicializacao unica do Supabase)
   Cria o cliente uma unica vez. Se a biblioteca do CDN ainda
   nao estiver pronta, tenta de novo algumas vezes e desiste.
   ============================================== */
(function () {
    'use strict';

    if (window.__aulooConfigCarregado) return;
    window.__aulooConfigCarregado = true;

    var SUPABASE_CONFIG = {
        url: 'https://qswvoxkhicficbdkcpzn.supabase.co',
        anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFzd3ZveGtoaWNmaWNiZGtjcHpuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgzNjAyNzMsImV4cCI6MjEwMzkzNjI3M30.KmzjytD0K7AxpY0n3teAUftWXzqitRLMyefsPq5F0KA'
    };

    var TENTATIVAS_MAX = 50;
    var INTERVALO_MS = 100;
    var tentativas = 0;

    function inicializarSupabase() {
        if (window.supabaseClient) return true;

        if (!window.supabase || !window.supabase.createClient) {
            if (++tentativas > TENTATIVAS_MAX) {
                console.error('Supabase nao carregou (CDN bloqueado ou offline?).');
                return false;
            }
            setTimeout(inicializarSupabase, INTERVALO_MS);
            return false;
        }

        try {
            window.supabaseClient = window.supabase.createClient(
                SUPABASE_CONFIG.url,
                SUPABASE_CONFIG.anonKey,
                {
                    auth: {
                        persistSession: true,
                        autoRefreshToken: true,
                        detectSessionInUrl: true,
                        flowType: 'pkce',
                        storage: window.localStorage,
                        storageKey: 'acervo-auth'
                    }
                }
            );
            return true;
        } catch (erro) {
            console.error('Erro ao inicializar Supabase:', erro);
            return false;
        }
    }

    window.SUPABASE_CONFIG = SUPABASE_CONFIG;
    window.inicializarSupabase = inicializarSupabase;
    inicializarSupabase();
})();
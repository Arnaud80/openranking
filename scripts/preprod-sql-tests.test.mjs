import { describe, expect, it, vi } from 'vitest';
import {
  CONTENEUR_SQL,
  PATH_SYSTEME,
  baseSql,
  chargerTests,
  executerTestsSql,
  main,
  preparerTransaction,
} from './preprod-sql-tests.mjs';

const ENV_LOCAL = { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321' };
const TEST_SIMPLE = { chemin: 'supabase/tests/simple.sql', sql: 'select 1;' };
const resultatOK = () => ({ status: 0, stdout: '', stderr: '' });

describe('baseSql', () => {
  it('utilise postgres par défaut et accepte une base jetable valide', () => {
    expect(baseSql(ENV_LOCAL)).toBe('postgres');
    expect(baseSql({ ...ENV_LOCAL, SUPABASE_SQL_TEST_DATABASE: 'openranking_sql_test' })).toBe(
      'openranking_sql_test',
    );
  });

  it.each(['Postgres', 'base;drop', '../base', 'base-tiret'])(
    'refuse le nom de base dangereux %s',
    (base) => {
      expect(() => baseSql({ ...ENV_LOCAL, SUPABASE_SQL_TEST_DATABASE: base })).toThrow(
        /Nom de base SQL local invalide/,
      );
    },
  );
});

describe('preparerTransaction', () => {
  it('conserve à l’identique un fichier déjà transactionnel', () => {
    const sql = '-- test\nbegin;\nselect 1;\nrollback;\n-- fin du test\n';
    expect(preparerTransaction(sql, 'deja.sql')).toBe(sql);
  });

  it('ajoute begin et rollback à un fichier qui n’en a pas', () => {
    expect(preparerTransaction('select 1;\n\n', 'nouveau.sql')).toBe(
      'begin;\nselect 1;\nrollback;\n',
    );
  });

  it.each(['begin;\nselect 1;', 'select 1;\nrollback;'])(
    'refuse une transaction incomplète : %s',
    (sql) => {
      expect(() => preparerTransaction(sql, 'incomplet.sql')).toThrow(/ambiguë/);
    },
  );

  it('refuse les bornes multiples ambiguës', () => {
    expect(() => preparerTransaction('begin;\nbegin;\nrollback;', 'ambigu.sql')).toThrow(
      /begin: 2, rollback: 1/,
    );
  });

  it.each(['commit;', 'commit work;', 'COMMIT TRANSACTION AND CHAIN;'])(
    'refuse la validation persistante %s',
    (commit) => {
      expect(() => preparerTransaction(`select 1;\n${commit}`, 'commit.sql')).toThrow(/COMMIT interdit/);
    },
  );

  it.each([
    'insert into public.users(id) values (gen_random_uuid());',
    'select 1;',
  ])('refuse toute instruction après le rollback : %s', (statement) => {
    expect(() => preparerTransaction(
      `begin;\nrollback;\n${statement}`,
      'apres-rollback.sql',
    )).toThrow(/rollback final: non/);
  });
});

describe('chargerTests', () => {
  it('découvre les vrais fichiers SQL triés et lisibles', () => {
    const tests = chargerTests();
    const chemins = tests.map((test) => test.chemin);
    expect(tests.length).toBeGreaterThanOrEqual(4);
    expect(chemins).toContain('supabase/tests/player-reminders.sql');
    expect(chemins).toContain('supabase/tests/securite_production_1_13_2.sql');
    expect(chemins).toEqual([...chemins].sort());
    for (const test of tests) expect(test.sql.length).toBeGreaterThan(0);
  });
});

describe('executerTestsSql', () => {
  it('exécute séquentiellement par points de code avec le PATH système fixe', () => {
    const spawn = vi.fn().mockReturnValue(resultatOK());
    const logger = { log: vi.fn() };
    const dejaTransactionnel = {
      chemin: 'supabase/tests/Z.sql',
      sql: 'begin;\nselect 1;\nrollback;\n',
    };
    const aEnvelopper = { chemin: 'supabase/tests/a.sql', sql: 'select 2;' };

    const nombre = executerTestsSql({
      tests: [aEnvelopper, dejaTransactionnel],
      env: ENV_LOCAL,
      spawn,
      logger,
    });

    expect(nombre).toBe(2);
    expect(spawn).toHaveBeenCalledTimes(2);
    const [commande, argumentsDocker, options] = spawn.mock.calls[0];
    expect(commande).toBe('docker');
    expect(argumentsDocker.slice(0, 3)).toEqual(['exec', '-i', CONTENEUR_SQL]);
    expect(argumentsDocker).toContain('ON_ERROR_STOP=1');
    expect(argumentsDocker[argumentsDocker.indexOf('-U') + 1]).toBe('supabase_admin');
    expect(argumentsDocker[argumentsDocker.indexOf('-d') + 1]).toBe('postgres');
    expect(options.env.PATH).toBe(PATH_SYSTEME);
    expect(options.env.NEXT_PUBLIC_SUPABASE_URL).toBe(ENV_LOCAL.NEXT_PUBLIC_SUPABASE_URL);
    expect(options.input).toBe(dejaTransactionnel.sql);
    expect(spawn.mock.calls[1][2].input).toBe('begin;\nselect 2;\nrollback;\n');
    expect(logger.log).toHaveBeenCalledTimes(2);
  });

  it('refuse une liste vide au lieu de réussir silencieusement', () => {
    const spawn = vi.fn();
    expect(() => executerTestsSql({ tests: [], env: ENV_LOCAL, spawn })).toThrow(/Aucun fichier/);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('refuse une cible hébergée avant de lancer Docker', () => {
    const spawn = vi.fn();
    expect(() => executerTestsSql({
      tests: [TEST_SIMPLE],
      env: { NEXT_PUBLIC_SUPABASE_URL: 'https://projet.supabase.co' },
      spawn,
    })).toThrow(/exige Supabase local/);
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each(['RESEND_API_KEY', 'VAPID_PRIVATE_KEY'])(
    'refuse la clé de notification %s',
    (cle) => {
      const spawn = vi.fn();
      expect(() => executerTestsSql({
        tests: [TEST_SIMPLE],
        env: { ...ENV_LOCAL, [cle]: 'cle-interdite' },
        spawn,
      })).toThrow(/Désactiver RESEND_API_KEY et VAPID_PRIVATE_KEY/);
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  it('propage une erreur de lancement de Docker', () => {
    const spawn = vi.fn().mockReturnValue({ error: new Error('docker introuvable'), status: null });
    expect(() => executerTestsSql({ tests: [TEST_SIMPLE], env: ENV_LOCAL, spawn })).toThrow(
      'docker introuvable',
    );
  });

  it('échoue avec le fichier et la sortie psql en cas de statut non nul', () => {
    const spawn = vi.fn().mockReturnValue({ status: 1, stdout: '', stderr: 'relation absente' });
    expect(() => executerTestsSql({ tests: [TEST_SIMPLE], env: ENV_LOCAL, spawn })).toThrow(
      /Échec de supabase\/tests\/simple\.sql[\s\S]*relation absente/,
    );
  });
});

describe('main', () => {
  it('charge la configuration, exécute les tests et retourne le code 0', () => {
    const loadEnv = vi.fn();
    const executer = vi.fn().mockReturnValue(4);
    const logger = { log: vi.fn(), error: vi.fn() };
    expect(main({ loadEnv, executer, logger })).toBe(0);
    expect(loadEnv).toHaveBeenCalledOnce();
    expect(executer).toHaveBeenCalledOnce();
    expect(logger.log).toHaveBeenCalledWith(
      '4 fichiers SQL validés sur la préprod locale ; aucune donnée conservée.',
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('utilise par défaut le chargement Node de .env.local', () => {
    const loadEnvFile = vi.spyOn(process, 'loadEnvFile').mockImplementation(() => {});
    const executer = vi.fn().mockReturnValue(4);
    const logger = { log: vi.fn(), error: vi.fn() };
    try {
      expect(main({ executer, logger })).toBe(0);
      expect(loadEnvFile).toHaveBeenCalledWith('.env.local');
      expect(executer).toHaveBeenCalledOnce();
      expect(logger.error).not.toHaveBeenCalled();
    } finally {
      loadEnvFile.mockRestore();
    }
  });

  it.each([
    [new Error('échec SQL'), 'échec SQL'],
    ['erreur texte', 'erreur texte'],
  ])('journalise l’erreur et retourne le code 1', (erreur, message) => {
    const logger = { log: vi.fn(), error: vi.fn() };
    const executer = vi.fn(() => { throw erreur; });
    expect(main({ loadEnv: vi.fn(), executer, logger })).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(message);
    expect(logger.log).not.toHaveBeenCalled();
  });
});

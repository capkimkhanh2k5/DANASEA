import hashlib
import importlib.util
import json
import os
import secrets
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('production', ROOT / 'scripts/ops/production.py')


class ProductionPreparationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.module = importlib.util.module_from_spec(SPEC)
        SPEC.loader.exec_module(cls.module)

    def test_prepare_preserves_credentials_oauth_and_existing_proxy_settings(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original = secrets.token_hex(32)
            (root / '.env').write_text('POSTGRES_DB=app\nPOSTGRES_USER=owner\nPOSTGRES_PASSWORD=' + original + '\nAPP_JWT_SECRET=' + original + '\n')
            auth = root / 'cli-proxy/auths/account.json'
            auth.parent.mkdir(parents=True)
            auth.write_text('oauth must survive')
            self.module.prepare(root)
            values = self.module.settings(root)
            self.assertEqual(values['APP_JWT_SECRET'], original)
            self.assertEqual(values['POSTGRES_PASSWORD'], original)
            self.assertEqual(len({values[k] for k in self.module.SECRETS}), len(self.module.SECRETS))
            config_path = root / 'private/cli-proxy/config.yaml'
            config = json.loads(config_path.read_text())
            self.assertEqual(config['access']['api-keys'], [values['AI_CLIPROXY_API_KEY']])
            self.assertEqual(config['oauth']['auth-dir'], '/auths')
            self.assertNotIn('api-keys', config)
            config['models'] = {'catalog': '/custom/catalog.json'}
            config_path.write_text(json.dumps(config))
            self.module.prepare(root)
            self.assertEqual(json.loads(config_path.read_text())['models'], config['models'])
            self.assertEqual(auth.read_text(), 'oauth must survive')
            self.assertEqual((root / '.env').stat().st_mode & 0o777, 0o600)
            self.assertEqual(config_path.stat().st_mode & 0o777, 0o600)

    def test_canonical_compose_env_parsing_and_no_shell_execution(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.env').write_text("POSTGRES_PASSWORD='literal$with#symbols'\nAPP_JWT_SECRET='$(touch SHOULD_NOT_EXIST)'\n")
            values = self.module.settings(root)
            self.assertEqual(values['POSTGRES_PASSWORD'], 'literal$with#symbols')
            self.assertEqual(values['APP_JWT_SECRET'], '$(touch SHOULD_NOT_EXIST)')
            self.assertFalse((root / 'SHOULD_NOT_EXIST').exists())

    def test_malformed_private_config_never_exposes_its_contents(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.env').write_text('POSTGRES_DB=app\nPOSTGRES_USER=owner\n')
            self.module.prepare(root)
            (root / 'frontend').mkdir()
            (root / 'frontend/nginx.prod.conf').write_text('fixture')
            config = root / 'private/cli-proxy/config.yaml'
            sensitive = secrets.token_hex(32)
            config.write_text('management: [\n  secret-key: ' + sensitive + '\n')
            with self.assertRaises(ValueError) as failure:
                self.module.check(root, self.module.settings(root))
            self.assertNotIn(sensitive, str(failure.exception))

    def test_private_management_key_cannot_be_missing_weak_or_reuse_client_key(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.env').write_text('POSTGRES_DB=app\nPOSTGRES_USER=owner\n')
            self.module.prepare(root)
            (root / 'frontend').mkdir()
            (root / 'frontend/nginx.prod.conf').write_text('fixture')
            config = root / 'private/cli-proxy/config.yaml'
            proxy = json.loads(config.read_text())
            values = self.module.settings(root)
            for key in ['', 'weak-management-key', values['AI_CLIPROXY_API_KEY']]:
                with self.subTest(key_type='missing' if not key else 'invalid'):
                    proxy['management']['secret-key'] = key
                    config.write_text(json.dumps(proxy))
                    with self.assertRaisesRegex(ValueError, 'management key'):
                        self.module.check(root, values)

    def test_network_overlap_only_permits_the_configured_edge_network(self):
        validate = self.module.validate_networks
        validate([{'Name': 'danasea_edge', 'IPAM': {'Config': [{'Subnet': '172.30.10.0/28'}]}}], [])
        for networks, routes in [
            ([{'Name': 'other', 'IPAM': {'Config': [{'Subnet': '172.30.0.0/16'}]}}], []),
            ([], [{'dst': '172.30.10.0/24', 'dev': 'vpn0'}]),
        ]:
            with self.assertRaises(ValueError):
                validate(networks, routes)

    def test_host_and_none_networks_without_ipam_subnets_are_ignored(self):
        self.module.validate_networks(
            [
                {'Name': 'host', 'IPAM': {'Config': None}},
                {'Name': 'none', 'IPAM': None},
            ],
            [],
        )

    def test_frontend_config_rejects_private_or_world_writable_permissions(self):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / 'nginx.prod.conf'
            config.write_text('public Nginx configuration')
            for mode in [0o600, 0o666]:
                config.chmod(mode)
                with self.assertRaises(ValueError):
                    self.module.validate_frontend_config(config)
            config.chmod(0o644)
            self.module.validate_frontend_config(config)

    def test_quyet_model_rejects_missing_tampered_unreadable_and_escaping_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            root.chmod(0o755)
            weights = root / 'model.safetensors'
            weights.write_bytes(b'fixture weights')
            weights.chmod(0o644)
            manifest = root / 'MANIFEST.sha256'
            manifest.write_text(hashlib.sha256(weights.read_bytes()).hexdigest() + '  model.safetensors\n')
            manifest.chmod(0o644)
            with patch.object(self.module, 'QUYET_MANIFEST_SHA256', hashlib.sha256(manifest.read_bytes()).hexdigest()):
                self.module.validate_quyet_model(str(root))
                weights.chmod(0o600)
                with self.assertRaisesRegex(ValueError, 'readable'):
                    self.module.validate_quyet_model(str(root))
                weights.chmod(0o644)
                weights.write_bytes(b'tampered')
                with self.assertRaisesRegex(ValueError, 'checksum'):
                    self.module.validate_quyet_model(str(root))
                weights.unlink()
                with self.assertRaisesRegex(ValueError, 'file path'):
                    self.module.validate_quyet_model(str(root))
            manifest.write_text('0' * 64 + '  ../outside\n')
            with (
                patch.object(self.module, 'QUYET_MANIFEST_SHA256', hashlib.sha256(manifest.read_bytes()).hexdigest()),
                self.assertRaisesRegex(ValueError, 'file path'),
            ):
                self.module.validate_quyet_model(str(root))
            with self.assertRaisesRegex(ValueError, 'pinned'):
                self.module.validate_quyet_model(str(root))
        with self.assertRaisesRegex(ValueError, 'absolute'):
            self.module.validate_quyet_model('')

    def test_database_role_cannot_be_the_migration_owner(self):
        with self.assertRaises(ValueError):
            self.module.runtime_role_sql({'POSTGRES_APP_USER': 'owner', 'POSTGRES_USER': 'owner', 'POSTGRES_DB': 'app', 'POSTGRES_APP_PASSWORD': secrets.token_hex(32)})
        sql = self.module.runtime_role_sql({'POSTGRES_APP_USER': 'app', 'POSTGRES_USER': 'owner', 'POSTGRES_DB': 'app', 'POSTGRES_APP_PASSWORD': secrets.token_hex(32)})
        self.assertIn('NOSUPERUSER', sql)
        self.assertIn('flyway_schema_history', sql)
        self.assertIn('REVOKE INSERT, UPDATE, DELETE', sql)

    def test_validate_compose_resource_limits_rejects_missing_or_under_sized_limits(self):
        base_services = {
            name: {'mem_limit': '268435456', 'memswap_limit': '536870912', 'cpus': 0.5}
            for name in self.module.REQUIRED_RESOURCE_LIMITED_SERVICES
        }
        self.module.validate_compose_resource_limits({'services': base_services})

        missing_mem = json.loads(json.dumps(base_services))
        del missing_mem['quyet']['mem_limit']
        with self.assertRaisesRegex(ValueError, 'quyet.*mem_limit'):
            self.module.validate_compose_resource_limits({'services': missing_mem})

        missing_cpus = json.loads(json.dumps(base_services))
        del missing_cpus['backend']['cpus']
        with self.assertRaisesRegex(ValueError, 'backend.*cpus'):
            self.module.validate_compose_resource_limits({'services': missing_cpus})

        bad_swap = json.loads(json.dumps(base_services))
        bad_swap['redis']['memswap_limit'] = '134217728'
        with self.assertRaisesRegex(ValueError, 'redis.*memswap_limit'):
            self.module.validate_compose_resource_limits({'services': bad_swap})


class DeploymentGuardTest(unittest.TestCase):
    def simulate_failed_deploy(self, infrastructure_changed, previous_worker=True):
        from scripts.tests.deploy_fixture import simulate
        result, calls, _ = simulate(infrastructure_changed, previous_worker)
        return result, calls

    def test_nginx_config_is_readable_without_relaxing_secret_permissions(self):
        _, calls = self.simulate_failed_deploy(False)
        self.assertIn(['preflight-modes', 0o644, 0o600], calls)

    def test_infrastructure_change_blocks_automatic_rollback(self):
        result, calls = self.simulate_failed_deploy(True)
        updates = [call for call in calls if call[0] == 'docker' and 'up' in call]
        self.assertEqual(result.returncode, 1)
        self.assertEqual(len(updates), 1)
        self.assertIn('Rollback blocked', result.stdout)
        self.assertFalse(any(call[0] == 'git' and 'checkout' in call and 'b' * 40 in call for call in calls))

    def test_compatible_rollback_only_restarts_applications_and_redacts_diagnostics(self):
        result, calls = self.simulate_failed_deploy(False)
        updates = [call for call in calls if call[0] == 'docker' and 'up' in call]
        self.assertEqual(result.returncode, 1)
        self.assertEqual(len(updates), 2)
        self.assertIn('--no-deps', updates[1])
        self.assertEqual(updates[1][-3:], ['quyet', 'backend', 'frontend'])
        self.assertNotIn('fake-diagnostic-password', result.stdout)

    def test_first_quyet_release_blocks_rollback_to_backend_without_worker(self):
        result, calls = self.simulate_failed_deploy(False, previous_worker=False)
        updates = [call for call in calls if call[0] == 'docker' and 'up' in call]
        self.assertEqual(result.returncode, 1)
        self.assertEqual(len(updates), 1)
        self.assertIn('Rollback blocked', result.stdout)

    def test_private_proxy_addresses_match_compose_and_backend(self):
        with tempfile.TemporaryDirectory() as directory:
            envfile = Path(directory) / '.env'
            text = (ROOT / '.env.example').read_text()
            for key in ['POSTGRES_APP_PASSWORD', 'APP_CHECKIN_QR_SECRET', 'APP_PAYMENT_WEBHOOK_SECRET', 'SPRING_REDIS_PASSWORD', 'SPRING_RABBITMQ_PASSWORD', 'AI_CLIPROXY_API_KEY', 'AI_QUYET_API_KEY']:
                text = text.replace(key + '=\n', key + '=' + secrets.token_hex(32) + '\n')
            text = text.replace('QUYET_MODEL_DIR=\n', 'QUYET_MODEL_DIR=/tmp/quyet-test-model\n')
            # The example targets a backend on the host; this fixture targets Docker production.
            text = text.replace('AI_QUYET_ENABLED=false\n', 'AI_QUYET_ENABLED=true\n')
            text = text.replace('AI_QUYET_BASE_URL=http://127.0.0.1:8091\n',
                                'AI_QUYET_BASE_URL=http://quyet:8091\n')
            envfile.write_text(text)
            environment = {key: value for key, value in os.environ.items()
                           if key not in ['AI_QUYET_ENABLED', 'AI_QUYET_BASE_URL', 'APP_VNPAY_SANDBOX_RETURN_ENABLED',
                                          'JAVA_TOOL_OPTIONS', 'MANAGEMENT_HEALTH_MAIL_ENABLED']}
            command = ['docker', 'compose', '--env-file', str(envfile), '-f', str(ROOT / 'docker-compose.prod.yml'), 'config', '--format', 'json']
            result = subprocess.run(command, env=environment, capture_output=True, text=True, check=True)
            config = json.loads(result.stdout)
            # Explicit .env values must remain configurable, including disabling backend calls.
            envfile.write_text(text.replace('AI_QUYET_ENABLED=true\n', 'AI_QUYET_ENABLED=false\n')
                              .replace('AI_QUYET_BASE_URL=http://quyet:8091\n',
                                       'AI_QUYET_BASE_URL=http://external-worker:8091\n')
                              .replace('APP_VNPAY_SANDBOX_RETURN_ENABLED=\n',
                                       'APP_VNPAY_SANDBOX_RETURN_ENABLED=false\n')
                              + '\nMANAGEMENT_HEALTH_MAIL_ENABLED=true\n')
            override = subprocess.run(command, env=environment, capture_output=True, text=True, check=True)
            overridden = json.loads(override.stdout)['services']['backend']['environment']
            self.assertEqual(overridden['AI_QUYET_ENABLED'], 'false')
            self.assertEqual(overridden['AI_QUYET_BASE_URL'], 'http://external-worker:8091')
            self.assertEqual(overridden['APP_VNPAY_SANDBOX_RETURN_ENABLED'], 'false')
            self.assertEqual(overridden['MANAGEMENT_HEALTH_MAIL_ENABLED'], 'true')
        worker = config['services']['quyet']
        backend = config['services']['backend']
        self.assertEqual(backend['environment']['AI_QUYET_ENABLED'], 'true')
        self.assertEqual(backend['environment']['AI_QUYET_BASE_URL'], 'http://quyet:8091')
        self.assertEqual(backend['environment']['AI_QUYET_API_KEY'], worker['environment']['AI_QUYET_API_KEY'])
        self.assertEqual(backend['environment']['APP_VNPAY_SANDBOX_RETURN_ENABLED'], 'true')
        self.assertEqual(backend['depends_on']['quyet']['condition'], 'service_healthy')
        self.assertNotIn('ports', worker)
        self.assertTrue(worker['volumes'][0]['read_only'])
        source = (ROOT / 'docker-compose.prod.yml').read_text()
        worker_source = source.split('\n  quyet:\n', 1)[1].split('\n  cli-proxy-api:\n', 1)[0]
        self.assertIn('        bind:\n          create_host_path: false\n', worker_source)
        self.assertIs(worker['volumes'][0].get('bind', {}).get('create_host_path', False), False)
        network = config['networks']['app']['ipam']['config'][0]
        self.assertEqual(network, {'subnet': '172.30.10.0/28', 'gateway': '172.30.10.1'})
        frontend = config['services']['frontend']['networks']['app']['ipv4_address']
        nginx = (ROOT / 'frontend/nginx.prod.conf').read_text()
        self.assertIn('set_real_ip_from ' + network['gateway'] + ';', nginx)
        self.assertIn("internal-proxies: '" + frontend.replace('.', '\\.') + "'", (ROOT / 'backend/src/main/resources/application-prod.yml').read_text())
        prod_mod = importlib.util.module_from_spec(SPEC)
        SPEC.loader.exec_module(prod_mod)
        prod_mod.validate_compose_resource_limits(config)
        for name, service in config['services'].items():
            self.assertGreater(int(service['mem_limit']), 0, name)
            self.assertGreaterEqual(int(service['memswap_limit']), int(service['mem_limit']), name)
            self.assertGreater(float(service['cpus']), 0.0, name)
        self.assertGreaterEqual(int(config['services']['rabbitmq']['mem_limit']), 384 * 1024 * 1024)
        self.assertTrue(config['services']['rabbitmq']['healthcheck'].get('start_period'))
        self.assertGreaterEqual(int(config['services']['quyet']['mem_limit']), 1792 * 1024 * 1024)
        self.assertTrue(config['services']['cli-proxy-api']['healthcheck'].get('start_period'))
        self.assertGreaterEqual(int(backend['mem_limit']), 1024 * 1024 * 1024)
        self.assertGreaterEqual(float(backend['cpus']), 3.5)
        self.assertIn('-Xms256m', backend['environment']['JAVA_TOOL_OPTIONS'])
        self.assertIn('-Xmx512m', backend['environment']['JAVA_TOOL_OPTIONS'])
        self.assertEqual(backend['environment']['MANAGEMENT_HEALTH_MAIL_ENABLED'], 'false')
        self.assertIn(backend['healthcheck']['start_period'], ('90s', '1m30s'))
        self.assertEqual(backend['healthcheck']['start_interval'], '2s')
        self.assertEqual(backend['environment']['AI_BUDGET_MAX_CONCURRENT_REQUESTS'], '8')
        self.assertEqual(worker['environment']['QUYET_CPU_THREADS'], '2')
        self.assertNotIn('X-Forwarded-Proto https', (ROOT / 'frontend/nginx.conf').read_text())
        self.assertIn('PRODUCTION_DEPLOY_ENABLED', (ROOT / '.github/workflows/cd.yml').read_text())

    def test_preflight_failure_never_starts_or_pulls_containers(self):
        from scripts.tests.deploy_fixture import simulate
        for legacy, script in ((False, 'scripts/ops/production.py'), (True, 'scripts/production.py')):
            with self.subTest(legacy_checkout=legacy):
                result, calls, _ = simulate(preflight_fails=True, legacy_checkout=legacy)
                self.assertNotEqual(result.returncode, 0)
                self.assertTrue(any(c[:2] == ['python3', script] for c in calls))
                self.assertFalse(any(c[0] == 'docker' for c in calls))

    def test_forced_command_rejects_extra_arguments_before_git(self):
        result = subprocess.run(['bash', str(ROOT / 'scripts/ops/deploy.sh')], env={**os.environ, 'SSH_ORIGINAL_COMMAND': 'deploy ' + 'a' * 40 + ' extra'}, capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 2)
        self.assertIn('Usage:', result.stderr)


if __name__ == '__main__':
    unittest.main()

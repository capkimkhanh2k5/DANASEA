package com.danasea.backend.modules.ai.infrastructure.knowledge;

import com.danasea.backend.modules.ai.application.ports.KnowledgeRetrievalPort.KnowledgeSearchQuery;
import com.danasea.backend.modules.ai.domain.models.KnowledgeAccessScope;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeCorpusSyncRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeDocumentRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeSectionRepository;
import com.danasea.backend.shared.i18n.SupportedLanguage;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class KnowledgeSyncAndTimeoutTest {

    @Test
    void syncAcquiresPostgreSqlAdvisoryXactLockOnlyOnPostgres() throws Exception {
        AiKnowledgeProperties props = new AiKnowledgeProperties();
        KnowledgeManifestLoader loader = mock(KnowledgeManifestLoader.class);
        KnowledgeMetadataValidator validator = mock(KnowledgeMetadataValidator.class);
        when(loader.load(anyString())).thenReturn(new KnowledgeManifestLoader.LoadedCorpus(
                "2026.12", "sha", "local", List.of()));

        KnowledgeSyncService service = new KnowledgeSyncService(
                props,
                loader,
                validator,
                mock(JpaAiKnowledgeDocumentRepository.class),
                mock(JpaAiKnowledgeSectionRepository.class),
                mock(JpaAiKnowledgeCorpusSyncRepository.class));

        DataSource dataSource = mock(DataSource.class);
        Connection pgConn = mock(Connection.class);
        DatabaseMetaData pgMeta = mock(DatabaseMetaData.class);
        PreparedStatement pgStmt = mock(PreparedStatement.class);
        when(dataSource.getConnection()).thenReturn(pgConn);
        when(pgConn.getMetaData()).thenReturn(pgMeta);
        when(pgMeta.getDatabaseProductName()).thenReturn("PostgreSQL");
        when(pgConn.prepareStatement("SELECT pg_advisory_xact_lock(?)")).thenReturn(pgStmt);

        service.setJdbcTemplate(new JdbcTemplate(dataSource));
        service.syncNow();
        verify(pgConn).prepareStatement("SELECT pg_advisory_xact_lock(?)");
        verify(pgStmt).execute();

        // Verify H2 skips pg_advisory_xact_lock
        Connection h2Conn = mock(Connection.class);
        DatabaseMetaData h2Meta = mock(DatabaseMetaData.class);
        when(dataSource.getConnection()).thenReturn(h2Conn);
        when(h2Conn.getMetaData()).thenReturn(h2Meta);
        when(h2Meta.getDatabaseProductName()).thenReturn("H2");

        service.syncNow();
        verify(h2Conn, never()).prepareStatement(anyString());
    }

    @SuppressWarnings("unchecked")
    @Test
    void retrievalAdapterEnforcesStatementTimeoutOnPostgres() throws Exception {
        AiKnowledgeProperties props = new AiKnowledgeProperties();
        props.setEnabled(true);
        props.setCustomerEnabled(true);
        props.setRetrievalTimeoutMs(250);

        DataSource dataSource = mock(DataSource.class);
        Connection pgConn = mock(Connection.class);
        DatabaseMetaData pgMeta = mock(DatabaseMetaData.class);
        Statement pgStmt = mock(Statement.class);
        when(dataSource.getConnection()).thenReturn(pgConn);
        when(pgConn.getMetaData()).thenReturn(pgMeta);
        when(pgMeta.getDatabaseProductName()).thenReturn("PostgreSQL");
        when(pgConn.createStatement()).thenReturn(pgStmt);

        JdbcTemplate springJdbc = new JdbcTemplate(dataSource);
        NamedParameterJdbcTemplate namedJdbc = mock(NamedParameterJdbcTemplate.class);
        when(namedJdbc.getJdbcOperations()).thenReturn(springJdbc);
        when(namedJdbc.query(anyString(), any(MapSqlParameterSource.class), any(RowMapper.class)))
                .thenReturn(List.of());

        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(txManager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());

        PostgresKnowledgeRetrievalAdapter adapter = new PostgresKnowledgeRetrievalAdapter(
                namedJdbc,
                props,
                (ObjectProvider<AiKnowledgeMetrics>) mock(ObjectProvider.class));
        adapter.setTransactionManager(txManager);

        var result = adapter.search(new KnowledgeSearchQuery(
                "chính sách hoàn tiền",
                SupportedLanguage.VI,
                KnowledgeAccessScope.customer(null),
                5));

        assertThat(result.status()).isEqualTo("NO_MATCH");
        verify(pgStmt).execute("SET LOCAL statement_timeout = 250");
    }

    @Test
    void normalizerRemovesAmbiguousBoiUnigramWhileKeepingSpecificBiCompound() {
        String plainSwimQuery = KnowledgeTextNormalizer.buildPostgresTsQuery("dịch vụ bơi lội");
        assertThat(plainSwimQuery)
                .doesNotContain("(khong <-> biet <-> boi)")
                .doesNotContain("(dieu <-> kien <-> tham <-> gia)");

        String nonSwimmerQuery = KnowledgeTextNormalizer.buildPostgresTsQuery("người không biết bơi có tham gia được không");
        assertThat(nonSwimmerQuery).contains("(khong <-> biet <-> boi)");
    }
}

package com.danasea.backend.modules.ai.infrastructure.knowledge;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.UUID;
import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.DefaultResourceLoader;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.EnableTransactionManagement;

import com.danasea.backend.modules.ai.infrastructure.persistence.entities.AiKnowledgeDocumentJpaEntity;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeCorpusSyncRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeDocumentRepository;
import com.danasea.backend.modules.ai.infrastructure.persistence.repositories.JpaAiKnowledgeSectionRepository;
import tools.jackson.databind.json.JsonMapper;

class KnowledgeStartupSyncTest {
    @Configuration(proxyBeanMethods = false)
    @EnableTransactionManagement
    static class Transactions { }

    @Test
    void startupRollsBackDocumentWritesAfterSectionWriteFails() {
        try (var context = new AnnotationConfigApplicationContext()) {
            var dataSource = new DriverManagerDataSource("jdbc:h2:mem:" + UUID.randomUUID()
                    + ";DB_CLOSE_DELAY=-1", "sa", "");
            var jdbc = new JdbcTemplate(dataSource);
            jdbc.execute("CREATE TABLE corpus (version VARCHAR(40))");
            jdbc.update("INSERT INTO corpus VALUES ('previous')");
            var documents = mock(JpaAiKnowledgeDocumentRepository.class);
            var sections = mock(JpaAiKnowledgeSectionRepository.class);
            when(documents.saveAndFlush(any())).thenAnswer(invocation -> {
                jdbc.update("UPDATE corpus SET version = 'new'");
                AiKnowledgeDocumentJpaEntity document = invocation.getArgument(0);
                document.setId(UUID.randomUUID());
                return document;
            });
            when(sections.saveAll(any())).thenThrow(new IllegalStateException("Section write failed"));

            context.register(Transactions.class, KnowledgeSyncService.class, KnowledgeStartupSync.class);
            context.registerBean(DataSource.class, () -> dataSource);
            context.registerBean(DataSourceTransactionManager.class, () -> new DataSourceTransactionManager(dataSource));
            context.registerBean(AiKnowledgeProperties.class);
            context.registerBean(KnowledgeManifestLoader.class,
                    () -> new KnowledgeManifestLoader(new DefaultResourceLoader(), JsonMapper.builder().build()));
            context.registerBean(KnowledgeMetadataValidator.class);
            context.registerBean(JpaAiKnowledgeDocumentRepository.class, () -> documents);
            context.registerBean(JpaAiKnowledgeSectionRepository.class, () -> sections);
            context.registerBean(JpaAiKnowledgeCorpusSyncRepository.class,
                    () -> mock(JpaAiKnowledgeCorpusSyncRepository.class));
            context.refresh();

            context.getBean(KnowledgeStartupSync.class).onApplicationReady();

            verify(sections).saveAll(any());
            assertEquals("previous", jdbc.queryForObject("SELECT version FROM corpus", String.class));
        }
    }
}

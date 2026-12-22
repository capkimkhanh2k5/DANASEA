package com.danasea.backend.modules.ai.infrastructure.quyet;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties({QuyetProperties.class, AiExecutionBudgetProperties.class})
public class QuyetConfiguration {}

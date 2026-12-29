package com.danasea.backend.modules.communication.application.email;

public interface TransactionalEmailPort {
    boolean enqueue(EmailRequest request);
}

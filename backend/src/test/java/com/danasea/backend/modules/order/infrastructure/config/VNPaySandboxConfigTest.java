package com.danasea.backend.modules.order.infrastructure.config;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.danasea.backend.configs.properties.VNPayProperties;

class VNPaySandboxConfigTest {
    private static final String PAY = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
    private static final String API = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction";
    private static final String ALT_PAY = "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html";
    private static final String ALT_API = "https://sandbox.vnpaytest.vn/merchant_webapi/api/transaction";
    private static final String RETURN = "https://demo.example.invalid/payment/vnpay-return";

    private MockEnvironment env(String pay, String api) {
        return new MockEnvironment().withProperty("VNPAY_PAY_URL", pay).withProperty("APP_VNPAY_API_URL", api);
    }

    private boolean enabled(String pay, String api) {
        return VNPaySandboxConfig.enabled(env(pay, api), new VNPayProperties("TEST", "unused", pay, RETURN, api));
    }

    @Test
    void onlyCompletePairsEnableReturn() {
        assertTrue(enabled(PAY, API));
        assertTrue(enabled(ALT_PAY, ALT_API));
        assertFalse(enabled(PAY, ALT_API));
        assertFalse(enabled(ALT_PAY, API));
        assertFalse(enabled(PAY.replace("sandbox.", "pay."), API.replace("sandbox.", "pay.")));
        assertFalse(enabled(PAY.replace("vnpayment.vn", "example.invalid"),
                API.replace("vnpayment.vn", "example.invalid")));
    }

    @Test
    void defaultsAndOverridesCannotEnableFallback() {
        var config = new VNPayProperties("TEST", "unused", PAY, RETURN, API);
        assertFalse(VNPaySandboxConfig.enabled(new MockEnvironment().withProperty("VNPAY_PAY_URL", PAY), config));
        assertFalse(VNPaySandboxConfig.enabled(new MockEnvironment().withProperty("APP_VNPAY_API_URL", API), config));
        assertFalse(enabled(PAY, ""));
        assertFalse(VNPaySandboxConfig.enabled(env(ALT_PAY, ALT_API), config));
        assertFalse(VNPaySandboxConfig.enabled(env(PAY, API),
                new VNPayProperties("TEST", "unused", PAY, RETURN + "?bad", API)));
    }

    @Test
    void rejectLookalikesAndNonExactUrls() {
        for (String url : new String[]{PAY, API}) {
            for (String altered : new String[]{url.replace("https:", "http:"), url.replace(".vn/", ".vn.invalid/"),
                    url.replace("sandbox.", "user@sandbox."), url.replace(".vn/", ".vn:443/"),
                    url + "?test", url + "#fragment", url + "/", url + " "}) {
                assertFalse(url.equals(PAY) ? enabled(altered, API) : enabled(PAY, altered));
            }
        }
    }
}

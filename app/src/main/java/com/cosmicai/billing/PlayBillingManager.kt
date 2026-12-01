package com.cosmicai.billing

import android.app.Activity
import android.content.Context
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.android.billingclient.api.acknowledgePurchase
import com.android.billingclient.api.queryProductDetails
import com.android.billingclient.api.queryPurchasesAsync
import com.cosmicai.security.CosmicSecurityGuard
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * COSMIC AI — Google Play Billing Library Manager (com.android.billingclient:billing-ktx)
 * Handles official Play Store subscription purchases and returns purchaseToken payloads
 * for server-side verification via Google Play Developer API.
 */
object PlayBillingManager {
    private val SUBSCRIPTION_PRODUCT_IDS = listOf(
        "cosmic_pro_weekly_49",
        "cosmic_pro_monthly_149",
        "cosmic_pro_quarterly_299",
        "cosmic_pro_yearly_999"
    )

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val _billingEvents = MutableSharedFlow<JSONObject>(extraBufferCapacity = 16)
    val billingEvents: SharedFlow<JSONObject> = _billingEvents.asSharedFlow()

    private var appContext: Context? = null
    private var currentActivityRef: WeakReference<Activity>? = null
    private var billingClient: BillingClient? = null
    private var productDetailsMap: Map<String, ProductDetails> = emptyMap()
    private var isConnected = false

    private val purchasesUpdatedListener = PurchasesUpdatedListener { billingResult, purchases ->
        when (billingResult.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                if (purchases != null) {
                    scope.launch {
                        for (purchase in purchases) {
                            processPurchase(purchase)
                        }
                    }
                }
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> {
                emitEvent("purchase_cancelled", message = "Google Play purchase was cancelled.")
            }
            else -> {
                emitEvent(
                    "purchase_error",
                    message = "Google Play Billing error (${billingResult.responseCode}): ${billingResult.debugMessage}"
                )
            }
        }
    }

    fun attachActivity(activity: Activity) {
        currentActivityRef = WeakReference(activity)
    }

    fun detachActivity(activity: Activity) {
        if (currentActivityRef?.get() === activity) {
            currentActivityRef = null
        }
    }

    fun initialize(context: Context) {
        appContext = context.applicationContext
        if (billingClient != null) {
            if (!isConnected) {
                startConnection()
            }
            return
        }

        billingClient = BillingClient.newBuilder(appContext!!)
            .setListener(purchasesUpdatedListener)
            .enablePendingPurchases(
                PendingPurchasesParams.newBuilder()
                    .enableOneTimeProducts()
                    .enablePrepaidPlans()
                    .build()
            )
            .build()

        startConnection()
    }

    private fun startConnection() {
        val client = billingClient ?: return
        client.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(billingResult: BillingResult) {
                if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
                    isConnected = true
                    scope.launch {
                        querySubscriptionsCatalog()
                        queryActivePurchases()
                    }
                } else {
                    isConnected = false
                }
            }

            override fun onBillingServiceDisconnected() {
                isConnected = false
            }
        })
    }

    private suspend fun querySubscriptionsCatalog() {
        val client = billingClient ?: return
        if (!isConnected) return
        val productList = SUBSCRIPTION_PRODUCT_IDS.map { id ->
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(id)
                .setProductType(BillingClient.ProductType.SUBS)
                .build()
        }
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(productList)
            .build()

        val result = client.queryProductDetails(params)
        if (result.billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
            val details = result.productDetailsList.orEmpty()
            productDetailsMap = details.associateBy { it.productId }
        }
    }

    fun launchSubscriptionPurchase(productId: String): JSONObject {
        if (!SUBSCRIPTION_PRODUCT_IDS.contains(productId)) {
            return JSONObject().apply {
                put("ok", false)
                put("message", "Unknown subscription product ID: $productId")
            }
        }

        val activity = currentActivityRef?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }
            ?: return JSONObject().apply {
                put("ok", false)
                put("message", "Active Android screen unavailable for Google Play Billing.")
            }

        if (CosmicSecurityGuard.isCompromised(activity)) {
            emitEvent(
                "purchase_error",
                productId = productId,
                message = "Security integrity check failed. Billing disabled on modified environments."
            )
            return JSONObject().apply {
                put("ok", false)
                put("message", "Security integrity check failed.")
            }
        }

        val client = billingClient
        if (client == null || !isConnected) {
            appContext?.let { initialize(it) }
            return JSONObject().apply {
                put("ok", false)
                put("message", "Connecting to Google Play Billing. Please try again in a second.")
            }
        }

        scope.launch {
            if (!productDetailsMap.containsKey(productId)) {
                querySubscriptionsCatalog()
            }
            val details = productDetailsMap[productId]
            val offerToken = details?.subscriptionOfferDetails?.firstOrNull()?.offerToken
            if (details == null || offerToken.isNullOrBlank()) {
                emitEvent(
                    "purchase_error",
                    productId = productId,
                    message = "Subscription plan '$productId' is not configured in Google Play Console yet."
                )
                return@launch
            }

            val productParams = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(details)
                .setOfferToken(offerToken)
                .build()

            val flowParams = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(listOf(productParams))
                .build()

            val launchRes = client.launchBillingFlow(activity, flowParams)
            if (launchRes.responseCode != BillingClient.BillingResponseCode.OK) {
                emitEvent(
                    "purchase_error",
                    productId = productId,
                    message = "Unable to open Google Play checkout: ${launchRes.debugMessage}"
                )
            }
        }

        return JSONObject().apply {
            put("ok", true)
            put("message", "Opening Google Play Billing checkout for $productId.")
            put("target", productId)
        }
    }

    fun requestActiveSubscriptionsCheck(): JSONObject {
        val client = billingClient
        if (client == null || !isConnected) {
            appContext?.let { initialize(it) }
            return JSONObject().apply {
                put("ok", false)
                put("message", "Google Play Billing not ready yet; reconnecting.")
            }
        }
        scope.launch {
            queryActivePurchases()
        }
        return JSONObject().apply {
            put("ok", true)
            put("message", "Checking active Google Play subscriptions...")
        }
    }

    private suspend fun queryActivePurchases() {
        val client = billingClient ?: return
        if (!isConnected) return
        val params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.SUBS)
            .build()
        val result = client.queryPurchasesAsync(params)
        if (result.billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
            val arr = JSONArray()
            for (purchase in result.purchasesList) {
                if (purchase.purchaseState == Purchase.PurchaseState.PURCHASED) {
                    if (!purchase.isAcknowledged) {
                        acknowledgePurchaseInternal(purchase)
                    }
                    val productId = purchase.products.firstOrNull() ?: continue
                    arr.put(JSONObject().apply {
                        put("productId", productId)
                        put("purchaseToken", purchase.purchaseToken)
                        put("orderId", purchase.orderId ?: "")
                        put("acknowledged", purchase.isAcknowledged)
                    })
                }
            }
            _billingEvents.tryEmit(JSONObject().apply {
                put("type", "active_purchases")
                put("purchases", arr)
            })
        }
    }

    private suspend fun processPurchase(purchase: Purchase) {
        val ctx = appContext
        if (ctx != null && CosmicSecurityGuard.isCompromised(ctx)) {
            emitEvent(
                "purchase_error",
                productId = purchase.products.firstOrNull(),
                message = "Security check rejected purchase processing in modified environment."
            )
            return
        }
        if (purchase.purchaseState == Purchase.PurchaseState.PURCHASED) {
            if (!purchase.isAcknowledged) {
                acknowledgePurchaseInternal(purchase)
            }
            val productId = purchase.products.firstOrNull() ?: ""
            _billingEvents.tryEmit(JSONObject().apply {
                put("type", "purchase_success")
                put("productId", productId)
                put("purchaseToken", purchase.purchaseToken)
                put("orderId", purchase.orderId ?: "")
            })
        } else if (purchase.purchaseState == Purchase.PurchaseState.PENDING) {
            emitEvent(
                "purchase_pending",
                productId = purchase.products.firstOrNull(),
                message = "Payment is pending in Google Play. Pro unlocks automatically once completed."
            )
        }
    }

    private suspend fun acknowledgePurchaseInternal(purchase: Purchase) {
        val client = billingClient ?: return
        val ackParams = AcknowledgePurchaseParams.newBuilder()
            .setPurchaseToken(purchase.purchaseToken)
            .build()
        client.acknowledgePurchase(ackParams)
    }

    private fun emitEvent(type: String, productId: String? = null, message: String? = null) {
        _billingEvents.tryEmit(JSONObject().apply {
            put("type", type)
            if (productId != null) put("productId", productId)
            if (message != null) put("message", message)
        })
    }
}

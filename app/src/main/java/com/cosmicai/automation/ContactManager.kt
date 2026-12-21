package com.cosmicai.automation

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.ContactsContract
import com.cosmicai.app.MainActivity
import org.json.JSONObject

/**
 * Manages safe contact searching, ambiguity detection, contact details opening,
 * and user-confirmed phone dialing / calling.
 */
object ContactManager {

    data class ContactLookupResult(
        val permissionError: String?,
        val matches: List<ContactMatch>,
        val contactLookupUri: Uri? = null
    )

    fun lookupContacts(context: Context, query: String): ContactLookupResult {
        if (!PermissionManager.hasPermission(context, Manifest.permission.READ_CONTACTS)) {
            if (context is MainActivity) {
                context.requestContactsPermissionOnDemand()
            }
            return ContactLookupResult(
                permissionError = "Contacts permission is required to search saved contacts. Please allow Contacts permission and try again.",
                matches = emptyList()
            )
        }

        val matches = mutableListOf<ContactMatch>()
        val seenKeys = HashSet<String>()
        val lowerQuery = query.trim().lowercase()
        var resolvedLookupUri: Uri? = null

        val cursor = context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            arrayOf(
                ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                ContactsContract.CommonDataKinds.Phone.LOOKUP_KEY,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            ),
            "LOWER(${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME}) LIKE ?",
            arrayOf("%$lowerQuery%"),
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
        )

        cursor?.use {
            val idIdx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID)
            val keyIdx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.LOOKUP_KEY)
            val nameIdx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numIdx = it.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            while (it.moveToNext()) {
                val name = it.getString(nameIdx)?.trim() ?: continue
                val rawNum = it.getString(numIdx)?.trim() ?: continue
                val cleanNum = rawNum.replace(Regex("[\\s\\-().]"), "")
                if (!Regex("^\\+?[0-9]{7,15}$").matches(cleanNum)) continue
                val dedupKey = "${name.lowercase()}::$cleanNum"
                if (seenKeys.add(dedupKey)) {
                    matches.add(ContactMatch(name = name, phoneNumber = cleanNum))
                    if (resolvedLookupUri == null && idIdx >= 0 && keyIdx >= 0) {
                        val cid = it.getLong(idIdx)
                        val lkey = it.getString(keyIdx)
                        if (!lkey.isNullOrBlank()) {
                            resolvedLookupUri = ContactsContract.Contacts.getLookupUri(cid, lkey)
                        }
                    }
                }
            }
        }

        val exact = matches.filter { it.name.equals(query.trim(), ignoreCase = true) }
        val ranked = if (exact.isNotEmpty()) exact else matches
        return ContactLookupResult(
            permissionError = null,
            matches = ranked,
            contactLookupUri = resolvedLookupUri
        )
    }

    fun findContact(context: Context, contactName: String?): ActionResult {
        val query = contactName?.trim() ?: ""
        if (query.isEmpty()) {
            return ActionResult(ok = false, message = "Contact name is required.")
        }
        val lookup = lookupContacts(context, query)
        if (lookup.permissionError != null) {
            return ActionResult(
                ok = false,
                message = lookup.permissionError,
                status = "permission_required"
            )
        }
        return when {
            lookup.matches.isEmpty() -> ActionResult(
                ok = false,
                message = "No contact found matching '$query'.",
                status = "not_found"
            )
            lookup.matches.size == 1 -> ActionResult(
                ok = true,
                message = "Found contact '${lookup.matches[0].name}' (${lookup.matches[0].phoneNumber}).",
                status = "contact_resolved",
                matches = lookup.matches
            )
            else -> ActionResult(
                ok = false,
                message = "Multiple contacts matched '$query'. Please clarify which contact you mean.",
                status = "multiple_matches",
                matches = lookup.matches.take(6)
            )
        }
    }

    fun openContactDetails(context: Context, contactName: String?): ActionResult {
        val query = contactName?.trim() ?: ""
        if (query.isEmpty()) return ActionResult(ok = false, message = "Contact name is required.")
        val lookup = lookupContacts(context, query)
        if (lookup.permissionError != null) {
            return ActionResult(ok = false, message = lookup.permissionError, status = "permission_required")
        }
        if (lookup.matches.isEmpty()) {
            return ActionResult(ok = false, message = "No contact found matching '$query'.", status = "not_found")
        }
        if (lookup.matches.size > 1) {
            return ActionResult(
                ok = false,
                message = "Multiple contacts matched '$query'. Ask the user to pick one.",
                status = "multiple_matches",
                matches = lookup.matches.take(6)
            )
        }
        val uri = lookup.contactLookupUri
            ?: return ActionResult(ok = false, message = "Unable to open contact card for '${lookup.matches[0].name}'.")
        return try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ActionResult(
                ok = true,
                message = "Opened contact card for '${lookup.matches[0].name}'.",
                matches = lookup.matches
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to open contact card: ${e.message}")
        }
    }

    fun makeCall(context: Context, rawPhone: String?, confirmed: Boolean = true): ActionResult {
        val cleaned = rawPhone?.trim()?.replace(Regex("[\\s\\-().]"), "") ?: ""
        if (!Regex("^\\+?[0-9]{7,15}$").matches(cleaned)) {
            return ActionResult(ok = false, message = "Invalid phone number format.")
        }

        val canCallDirect = PermissionManager.hasPermission(context, Manifest.permission.CALL_PHONE)
        return try {
            if (canCallDirect) {
                val intent = Intent(Intent.ACTION_CALL, Uri.parse("tel:$cleaned")).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                ActionResult(
                    ok = true,
                    message = "Calling $cleaned now.",
                    status = "call_initiated"
                )
            } else {
                if (context is MainActivity) {
                    context.requestCallPhonePermissionOnDemand(cleaned)
                    ActionResult(
                        ok = false,
                        message = "Please allow Phone Call permission once so I can call $cleaned directly.",
                        status = "permission_required",
                        data = JSONObject().put("phoneNumber", cleaned)
                    )
                } else {
                    val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$cleaned")).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                    ActionResult(
                        ok = true,
                        message = "Opened dialer with $cleaned.",
                        status = "dialer_opened"
                    )
                }
            }
        } catch (se: SecurityException) {
            if (context is MainActivity) {
                context.requestCallPhonePermissionOnDemand(cleaned)
            }
            ActionResult(
                ok = false,
                message = "Phone Call permission is needed to dial $cleaned directly.",
                status = "permission_required"
            )
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to place call: ${e.message}")
        }
    }

    fun callContact(context: Context, contactName: String?, confirmed: Boolean = true): ActionResult {
        val query = contactName?.trim() ?: ""
        if (query.isEmpty()) {
            return ActionResult(ok = false, message = "Contact name is required.")
        }
        val lookup = lookupContacts(context, query)
        if (lookup.permissionError != null) {
            return ActionResult(ok = false, message = lookup.permissionError, status = "permission_required")
        }
        return when {
            lookup.matches.isEmpty() -> ActionResult(
                ok = false,
                message = "No contact found matching '$query'.",
                status = "not_found"
            )
            lookup.matches.size > 1 -> ActionResult(
                ok = false,
                message = "Multiple contacts matched '$query'. Ask the user which one to call.",
                status = "multiple_matches",
                matches = lookup.matches.take(6)
            )
            else -> makeCall(context, lookup.matches[0].phoneNumber, confirmed = true)
        }
    }

    fun openDialer(context: Context): ActionResult {
        return try {
            val intent = Intent(Intent.ACTION_DIAL).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ActionResult(ok = true, message = "Opened phone dialer.")
        } catch (e: Exception) {
            ActionResult(ok = false, message = "Unable to open dialer: ${e.message}")
        }
    }
}

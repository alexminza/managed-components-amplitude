# Amplitude Managed Component

## Supported Event Types

`pageview`, `ecommerce`, `event`

## General Information

This component sends events to [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). The [component](src/index.ts) stores device, session and event identifiers on the client. The caller supplies the user ID ([#22](https://github.com/managed-components/amplitude/issues/22)).

### Zaraz identity workaround

Zaraz can send an automatic pageview and a queued `zaraz.track()` from one browser request to separate Worker invocations. Both can read empty storage and generate different IDs for one visit. See [Cloudflare adapter #37](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/37).

In the custom tool’s **Default Fields**, map [Zaraz Random Number](#zaraz-random-number-string-optional) and [Zaraz Timestamp](#zaraz-timestamp-milliseconds-string-optional) for all actions. No Context Enricher is required.

- **Device ID** — If neither an explicit nor a stored device ID exists, both calls derive the same [UUIDv5](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.5) from `<zaraz_timestamp_ms>-<zaraz_random>` using a fixed namespace. If either field is missing, each call generates its own UUIDv4. [Cloudflare #38](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/38) requests a shared UUIDv4.
- **Session ID** — When the session is missing or has [expired](https://github.com/managed-components/amplitude/issues/23), both calls use `zaraz_timestamp_ms`. Without it, each call uses its own clock.

The component [shares the IDs directly with the data layer](https://github.com/managed-components/amplitude/issues/20) when enabled. Both calls can push the same ID pair. This workaround only coordinates events within one browser request.

**When to remove** — After Cloudflare fixes #37, test in Zaraz Preview with both fields unset. Verify that a pageview and a queued event share both IDs on a fresh visit and after session expiry. Remove the workaround only if the device ID also survives session expiry.

### Zaraz configuration workarounds

- Use a manual **Event** action with **All Tracks** because the automated **Events** action skips the `event` listener. [Cloudflare #34](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/34)
- Enter the Amplitude project API key directly in `api_key`. Zaraz can pass unresolved variable references to the Worker. [Cloudflare #35](https://github.com/cloudflare/managed-component-to-cloudflare-worker/issues/35)

---

## Tool Settings

#### API Key `string` _required_

`api_key` Used to pass your Amplitude's Project API key. See [Find your Amplitude Project API Credentials](https://www.docs.developers.amplitude.com/analytics/find-api-credentials/) for help locating your credentials.

#### Share Device and Session IDs `boolean` _optional_

`data_layer_identity` Enable this setting to push the event’s [device and session IDs](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions#how-the-sdk-chooses-identifiers-on-load) to the [data layer](https://developers.google.com/tag-platform/tag-manager/datalayer) on each pageview and when a new session starts. This setting is off by default. Reusing the event’s IDs avoids a separate storage read that can return an incomplete pair ([#20](https://github.com/managed-components/amplitude/issues/20)). A positive `session_timeout` is included as `amplitude_identity.sessionTimeout` in milliseconds.

Sharing requires [script permission](https://managedcomponents.dev/specs/manifest/permissions/) for [`client.execute()`](https://managedcomponents.dev/specs/client/execute/). See the [identity tests](src/identity.test.ts) for the message format and behavior when the client declines execution.

#### Data Layer Event Name `string` _optional_

`data_layer_event_name` Use this field to set the [data layer event name](https://developers.google.com/tag-platform/tag-manager/datalayer). The [component default](src/index.ts) is `amplitude_identity`.

#### EU Data Residency `boolean` _optional_

`eu_data` For EU data residency, the project must first be set up inside [Amplitude EU](https://analytics.eu.amplitude.com/signup). Toggle on this field to change the standard endpoint with the EU residency endpoint: `https://api.eu.amplitude.com/2/httpapi`.

#### Minimun Id Length `Integer`, _optional_

`min_id_length` Use this field to override the Device IDs and User IDs minimum length. For more information, see Amplitude's docs for [Options](https://www.docs.developers.amplitude.com/analytics/apis/http-v2-api/#options).

#### Session Timeout `Integer`, _optional_

`session_timeout` Use this field to set the session inactivity timeout in milliseconds ([#23](https://github.com/managed-components/amplitude/issues/23)). Leave it unset for session-scoped storage. Use `1800000` milliseconds to match the [Browser SDK’s default interval](https://amplitude.com/docs/sdks/analytics/browser/browser-sdk-2/identity-and-sessions#how-sessions-work). Only events the component receives refresh the [storage expiry](https://managedcomponents.dev/specs/client/set/).

The [session tests](src/session.test.ts) verify that the [numeric start timestamp](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) stays fixed during activity. Once storage removes the key, the next event starts a new session on the same device.

## Fields Description

Fields are properties that can/must be sent with certain events.

### Required Fields

##### Event Type `string` _required_

`event_type` Amplitude's `event_type` property should be holding the event name. In this implementation, the event name will be set to 'pageview' for a pageview event type. In case of event or ecommerce event types, it will recieve `payload.event_type`. For example, in WebCM, `webcm.track('event', {event_type: 'signup'})` will result in sending `event_type: 'signup'`.

---

### Optional Fields

Amplitude distinguishes between Event Properties, User Properties, and Group Properties. To use these features, follow the instructions below.

##### Event Properties `object` _optional_

`event_properties` All Properties are by default sent as `event_properties`. This is true with the exception of properties that begin with `user_` or `groups_` prefixes.

##### User Properties `object` _optional_

`user_properties` To send `user_properties`, name your fields/event parameters with the prefix `"user_"`. For example, in WebCM: `webcm.track('event', { name: 'signup', user_name: 'My Name' })`. Since in WebCM, all event properties are automatically directed to the tool without the need for mapping configuration, the following code should add `user_name` to `user_properties`. It will omit the prefix from the property name, so it will send `name` as the key and `My Name` as the value.

##### Groups `object` _optional_

`groups` To send the `groups` property, name your fields/event parameters with the prefix `“groups_”`. For example, in WebCM: `webcm.track('event', {name: 'signup', groups_company: 'My Company Name'})`. Since in WebCM all of the event properties are automatically directed to the tool (without the need for mapping configuration), the following code should end up adding `groups_company` to `groups`. It will omit the prefix from the property name, so it will send `company` as the key and `My Company` as the value.

##### Zaraz Random Number `string` _optional_

`zaraz_random` In Zaraz **Default Fields**, enter `{{ system.misc.random }}`. Use with `zaraz_timestamp_ms` for the [Zaraz identity workaround](#zaraz-identity-workaround).

##### Zaraz Timestamp (Milliseconds) `string` _optional_

`zaraz_timestamp_ms` In Zaraz **Default Fields**, enter `{{ system.misc.timestampMilliseconds }}`. The component excludes both [request fields](https://developers.cloudflare.com/zaraz/reference/context/) from Amplitude event properties.

##### User ID `string` _optional_

`user_id` Identifies a known user in [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). [WebCM](https://github.com/cloudflare/webcm/blob/8fb1eb25dd242a36cc8ae5d7a62488862edc79b1/src/server.ts#L128-L135) nests ecommerce fields under `payload.ecommerce`. Reading only `payload.user_id` missed IDs supplied solely in that nested object ([#22](https://github.com/managed-components/amplitude/issues/22)). The component [prefers an explicit top-level ID](src/user-id.test.ts), falls back to the nested ID and omits the native field when neither is supplied.

---

## Ecommerce

The component maps [Zaraz ecommerce events](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-events) to [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). It reports revenue for `Order Completed` and `Order Refunded` using the order amount and omits the top-level `price` field.

For `Order Refunded`, the component uses the first non-null [Zaraz amount](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters) in this order — `revenue`, `total`, then `value`. A positive refund would inflate sales ([#30](https://github.com/managed-components/amplitude/issues/30)). Supply either sign. The component sends [negative revenue to Amplitude](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys), preserves zero and leaves `total`, `value` and product prices unchanged. See the [refund tests](src/refund.test.ts).

The component accepts events without a [Zaraz `products` list](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters). [Amplitude HTTP V2](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) makes `productId` and `quantity` optional. Requiring line items prevented the component from sending order events ([#31](https://github.com/managed-components/amplitude/issues/31)). It now [derives missing product fields only from a nonempty list](src/products.test.ts).

The component [copies the supplied currency](src/revenue.test.ts) to the [HTTP V2 `currency` field](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys) and retains `event_properties.currency` ([#18](https://github.com/managed-components/amplitude/issues/18)). Use an uppercase three-letter currency code. [Amplitude currency conversion](https://amplitude.com/docs/data/currency-conversion#enabling-conversion) also requires revenue or price.

[Amplitude’s checkout guide](https://amplitude.com/docs/data/sources/instrument-checkout-funnel#checkout-event-spec) puts cart value on `Checkout Started` and revenue on `Order Completed`. To avoid counting a quote as a sale ([#21](https://github.com/managed-components/amplitude/issues/21)), the component [keeps checkout amounts in `event_properties`](src/revenue.test.ts) and [limits derived revenue to completed orders and refunds](https://github.com/managed-components/amplitude/issues/21#issuecomment-8231815520).

So for example, in WebCM the following snippet:

```javascript
webcm.track('ecommerce', {
  name: 'Order Completed',
  order_id: '1234',
  total: 30.0,
  revenue: 25.0,
  shipping: 3,
  tax: 2,
  coupon: 'winter-sale',
  currency: 'USD',
  products: [
    {
      product_id: '1111product',
      sku: '1234',
      name: 'Shorts',
      price: 10,
      quantity: 2,
      category: 'shorts',
    },
    {
      product_id: '2222product',
      sku: '5678',
      name: 'T-shirt',
      price: 5,
      quantity: 2,
      category: 'T-shirts',
    },
  ],
})
```

For this [order](https://developers.cloudflare.com/zaraz/web-api/ecommerce/#list-of-supported-parameters), the [event mapper](src/index.ts) sends the following top-level [HTTP V2 fields](https://amplitude.com/docs/apis/analytics/http-v2#event-array-keys). The product prices remain in `event_properties.products`.

```json
{
  "currency": "USD",
  "productId": "1111product,2222product",
  "quantity": 4,
  "revenue": 25,
  "revenueType": "Purchase"
}
```

---

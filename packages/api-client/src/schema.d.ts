export interface paths {
    "/api/auth/me/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["auth_me_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/password/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["auth_password_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/token/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * @description Takes a set of user credentials and returns an access and refresh JSON web
         *     token pair to prove the authentication of those credentials.
         */
        post: operations["auth_token_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/token/refresh/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * @description Takes a refresh type JSON web token and returns an access type JSON web
         *     token if the refresh token is valid.
         */
        post: operations["auth_token_refresh_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/ws-ticket/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["auth_ws_ticket_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/schema/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * @description OpenApi3 schema for this API. Format can be selected via content negotiation.
         *
         *     - YAML: application/vnd.oai.openapi
         *     - JSON: application/vnd.oai.openapi+json
         */
        get: operations["schema_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/farmers/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_farmers_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/farmers/{id}/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_farmers_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/farmers/lookup/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_farmers_lookup_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/farmers/fodder-search/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["v1_farmers_fodder_search_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/farmers/search/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["v1_farmers_search_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/monthly-progress/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_monthly_progress_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/offtakes/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_offtakes_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/offtake-pricing/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_offtake_pricing_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/orders/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_orders_list"];
        put?: never;
        post: operations["v1_orders_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/orders/programmes/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_orders_programmes_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/orders/submissions/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_orders_submissions_list"];
        put?: never;
        post: operations["v1_orders_submissions_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/orders/submissions/{submission_id}/feedback/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["v1_orders_submissions_feedback_partial_update"];
        trace?: never;
    };
    "/api/v1/per-diem/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_per_diem_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reference/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_reference_retrieve"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requisitions/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["v1_requisitions_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sync/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["v1_sync_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /**
         * @description * `goat` - Goats
         *     * `sheep` - Sheep
         *     * `cattle` - Cattle
         * @enum {string}
         */
        AnimalEnum: "goat" | "sheep" | "cattle";
        FarmerDelta: {
            results: components["schemas"]["FarmerRow"][];
            next_cursor: string | null;
            deleted_ids: number[];
            /** Format: date-time */
            server_time: string;
        };
        FarmerDetail: {
            readonly id: number;
            national_id: string;
            name: string;
            phone?: string;
            /** Format: date-time */
            readonly updated_at: string;
            gender?: string;
            id_is_generated?: boolean;
        };
        FarmerRow: {
            readonly id: number;
            national_id: string;
            name: string;
            phone?: string;
            /** Format: date-time */
            readonly updated_at: string;
        };
        FarmerSearchQuery: {
            programme: number;
            q: string;
            exact_id?: boolean;
            /** @enum {string} */
            farmer_type?: "fodder" | "livestock";
        };
        FodderSearchDetails: {
            readonly id: number;
            readonly name: string;
            county?: string;
            readonly subcounty: string;
            readonly ward: string;
            location?: string;
            total_acres: string | null;
            readonly age: string | null;
            /** Format: date-time */
            readonly updated_at: string;
        };
        FodderSearchResult: {
            farmer: components["schemas"]["FarmerDetail"];
            readonly fodder: components["schemas"]["FodderSearchDetails"];
            readonly can_update: boolean;
            readonly update_status: (components["schemas"]["UpdateStatusEnum"] | components["schemas"]["NullEnum"]) | null;
        };
        UpdateStatusEnum: "pending" | "approved" | "rejected";
        FarmerSearchResult: {
            readonly id: number;
            national_id: string;
            name: string;
            phone?: string;
            /** Format: date-time */
            readonly updated_at: string;
            gender?: string;
            id_is_generated?: boolean;
            readonly registration: {
                readonly id: number;
                /** Format: date */
                date: string;
                county?: string;
                location?: string;
                readonly details: { [key: string]: unknown };
                /** Format: date-time */
                readonly updated_at: string;
            };
            readonly update_status: "pending" | "approved" | "rejected" | null;
            readonly can_update: boolean;
        };
        /**
         * @description * `national_id` - national_id
         *     * `phone_name` - phone_name
         * @enum {string}
         */
        MatchedByEnum: "national_id" | "phone_name";
        /** @enum {unknown} */
        NullEnum: null;
        MonthlyProgress: {
            /** Format: date */
            as_of: string;
            registrations: components["schemas"]["RegistrationProgress"];
            training: components["schemas"]["TrainingProgress"];
            registration_locations: components["schemas"]["RegistrationLocation"][];
            recent_locations: components["schemas"]["RecentLocation"][];
        };
        RegistrationLocation: {
            county: string;
            location: string;
            count: number;
        };
        RecentLocation: {
            county: string;
            location: string;
            /** Format: date */
            date: string;
        };
        RegistrationProgress: {
            female: number;
            male: number;
            other: number;
            daily: number[];
            weekly: number[];
        };
        TrainingProgress: {
            sessions: number;
            female: number;
            male: number;
        };
        OfftakeHistoryRow: {
            readonly id: number;
            readonly farmer_name: string;
            readonly farmer_gender: string;
            /** @default  */
            readonly animal_type: string;
            /** Format: date */
            date: string;
            readonly submitted_at: string | null;
            goats?: unknown;
            readonly total_price: string | null;
        };
        PaginatedOfftakeHistoryRowList: {
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?cursor=cD00ODY%3D"
             */
            next?: string | null;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?cursor=cj0xJnA9NDg3
             */
            previous?: string | null;
            results: components["schemas"]["OfftakeHistoryRow"][];
        };
        OfftakePricingState: {
            /** Format: decimal */
            price_per_kg: string;
            /** Format: decimal */
            carcass_ratio: string;
            /** Format: date-time */
            readonly updated_at: string;
        };
        Operation: {
            /** Format: uuid */
            client_id: string;
            type: string;
            payload: {
                [key: string]: unknown;
            };
        };
        OrderCreate: {
            /** Format: uuid */
            client_id: string;
            programme: number;
            animal: components["schemas"]["AnimalEnum"];
            quantity: number;
        };
        OrderRow: {
            readonly id: number;
            programme: number;
            programme_name: string;
            animal: components["schemas"]["AnimalEnum"];
            /** Format: int64 */
            quantity: number;
            /** Format: int64 */
            remaining: number;
            /** Format: date-time */
            readonly created_at: string;
        };
        PaginatedFarmerDeltaList: {
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?cursor=cD00ODY%3D"
             */
            next?: string | null;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?cursor=cj0xJnA9NDg3
             */
            previous?: string | null;
            results: components["schemas"]["FarmerDelta"][];
        };
        PaginatedOrderRowList: {
            /** @example 123 */
            count: number;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=400&limit=100
             */
            next?: string | null;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=200&limit=100
             */
            previous?: string | null;
            results: components["schemas"]["OrderRow"][];
        };
        PaginatedPerDiemRowList: {
            /** @example 123 */
            count: number;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=400&limit=100
             */
            next?: string | null;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=200&limit=100
             */
            previous?: string | null;
            results: components["schemas"]["PerDiemRow"][];
        };
        PaginatedRequisitionTrackRowList: {
            /** @example 123 */
            count: number;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=400&limit=100
             */
            next?: string | null;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=200&limit=100
             */
            previous?: string | null;
            results: components["schemas"]["RequisitionTrackRow"][];
        };
        PaginatedSubmissionRowList: {
            /** @example 123 */
            count: number;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=400&limit=100
             */
            next?: string | null;
            /**
             * Format: uri
             * @example http://api.example.org/accounts/?offset=200&limit=100
             */
            previous?: string | null;
            results: components["schemas"]["SubmissionRow"][];
        };
        PasswordChange: {
            current_password: string;
            new_password: string;
        };
        PatchedFeedbackInput: {
            feedback?: string;
        };
        PerDiemRow: {
            readonly id: number;
            /** Format: date */
            date: string;
            /** Format: date */
            end_date: string;
            origin: string;
            destination: string;
            purpose: string;
            /** Format: decimal */
            total: string;
        };
        Profile: {
            id: number;
            name: string;
            role: string;
            phone: string;
            /** Format: email */
            email: string;
            can_manage_orders: boolean;
            programmes: components["schemas"]["ProgrammeRow"][];
        };
        ProgrammeRow: {
            id: number;
            name: string;
        };
        ReferenceItem: {
            readonly id: number;
            kind: string;
            name: string;
            parent: string;
            readonly programme_id: number | null;
        };
        ReferenceResponse: {
            programmes: components["schemas"]["ProgrammeRow"][];
            items: components["schemas"]["ReferenceItem"][];
        };
        /**
         * @description * `per_diem` - per_diem
         *     * `fuel` - fuel
         * @enum {string}
         */
        RequestKindEnum: "per_diem" | "fuel";
        RequisitionTrackRow: {
            id: number;
            /** Format: date */
            date: string;
            purpose: string;
            /** Format: decimal */
            request_amount: string;
            request_kind: components["schemas"]["RequestKindEnum"];
            status: components["schemas"]["RequisitionTrackRowStatusEnum"];
        };
        /**
         * @description * `submitted` - Submitted
         *     * `approved` - Approved
         *     * `authorized` - Authorized
         *     * `completed` - Completed
         * @enum {string}
         */
        RequisitionTrackRowStatusEnum: "submitted" | "approved" | "authorized" | "completed";
        SubmissionCreate: {
            /** Format: uuid */
            client_id: string;
            field_context: {
                [key: string]: unknown;
            };
            animal?: components["schemas"]["AnimalEnum"];
            order?: number;
            quantity: number;
        };
        SubmissionRow: {
            readonly id: number;
            order?: number | null;
            animal: components["schemas"]["AnimalEnum"];
            /** Format: int64 */
            quantity: number;
            readonly officer_name: string;
            programme_name: string;
            /** Format: date */
            date: string;
            county?: string;
            subcounty: string;
            ward: string;
            location?: string;
            feedback?: string;
            /** Format: date-time */
            readonly created_at: string;
        };
        SyncRequest: {
            /** Format: uuid */
            device_id: string;
            operations: components["schemas"]["Operation"][];
        };
        SyncResponse: {
            results: components["schemas"]["SyncResult"][];
        };
        SyncResult: {
            /** Format: uuid */
            client_id: string | null;
            status: components["schemas"]["SyncResultStatusEnum"];
            farmer_id?: number;
            group_id?: number;
            training_id?: number;
            requisition_id?: number;
            update_request_id?: number;
            national_id?: string;
            matched_by?: (components["schemas"]["MatchedByEnum"] | components["schemas"]["NullEnum"]) | null;
            errors?: string[];
        };
        /**
         * @description * `created` - created
         *     * `matched_existing` - matched_existing
         *     * `duplicate_replay` - duplicate_replay
         *     * `rejected` - rejected
         * @enum {string}
         */
        SyncResultStatusEnum: "created" | "matched_existing" | "duplicate_replay" | "rejected";
        Ticket: {
            ticket: string;
        };
        TokenObtainPair: {
            username: string;
            password: string;
            readonly access: string;
            readonly refresh: string;
        };
        TokenRefresh: {
            readonly access: string;
            refresh: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    auth_me_retrieve: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Profile"];
                };
            };
        };
    };
    auth_password_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PasswordChange"];
                "application/x-www-form-urlencoded": components["schemas"]["PasswordChange"];
                "multipart/form-data": components["schemas"]["PasswordChange"];
            };
        };
        responses: {
            /** @description No response body */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    auth_token_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenObtainPair"];
                "application/x-www-form-urlencoded": components["schemas"]["TokenObtainPair"];
                "multipart/form-data": components["schemas"]["TokenObtainPair"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TokenObtainPair"];
                };
            };
        };
    };
    auth_token_refresh_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TokenRefresh"];
                "application/x-www-form-urlencoded": components["schemas"]["TokenRefresh"];
                "multipart/form-data": components["schemas"]["TokenRefresh"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TokenRefresh"];
                };
            };
        };
    };
    auth_ws_ticket_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Ticket"];
                };
            };
        };
    };
    schema_retrieve: {
        parameters: {
            query?: {
                format?: "json" | "yaml";
                lang?: "af" | "ar" | "ar-dz" | "ast" | "az" | "be" | "bg" | "bn" | "br" | "bs" | "ca" | "ckb" | "cs" | "cy" | "da" | "de" | "dsb" | "el" | "en" | "en-au" | "en-gb" | "eo" | "es" | "es-ar" | "es-co" | "es-mx" | "es-ni" | "es-ve" | "et" | "eu" | "fa" | "fi" | "fr" | "fy" | "ga" | "gd" | "gl" | "he" | "hi" | "hr" | "hsb" | "hu" | "hy" | "ia" | "id" | "ig" | "io" | "is" | "it" | "ja" | "ka" | "kab" | "kk" | "km" | "kn" | "ko" | "ky" | "lb" | "lt" | "lv" | "mk" | "ml" | "mn" | "mr" | "ms" | "my" | "nb" | "ne" | "nl" | "nn" | "os" | "pa" | "pl" | "pt" | "pt-br" | "ro" | "ru" | "sk" | "sl" | "sq" | "sr" | "sr-latn" | "sv" | "sw" | "ta" | "te" | "tg" | "th" | "tk" | "tr" | "tt" | "udm" | "ug" | "uk" | "ur" | "uz" | "vi" | "zh-hans" | "zh-hant";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.oai.openapi": {
                        [key: string]: unknown;
                    };
                    "application/yaml": {
                        [key: string]: unknown;
                    };
                    "application/vnd.oai.openapi+json": {
                        [key: string]: unknown;
                    };
                    "application/json": {
                        [key: string]: unknown;
                    };
                };
            };
        };
    };
    v1_farmers_list: {
        parameters: {
            query?: {
                county?: string;
                cursor?: string;
                fields?: string;
                /** @description Which field to use when ordering the results. */
                ordering?: string;
                programme?: string;
                updated_since?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaginatedFarmerDeltaList"];
                };
            };
        };
    };
    v1_farmers_retrieve: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A unique integer value identifying this farmer. */
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FarmerDetail"];
                };
            };
        };
    };
    v1_farmers_lookup_retrieve: {
        parameters: {
            query: {
                national_id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FarmerDetail"];
                };
            };
        };
    };
    v1_farmers_fodder_search_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FarmerSearchQuery"];
                "application/x-www-form-urlencoded": components["schemas"]["FarmerSearchQuery"];
                "multipart/form-data": components["schemas"]["FarmerSearchQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FodderSearchResult"][];
                };
            };
        };
    };
    v1_farmers_search_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FarmerSearchQuery"];
                "application/x-www-form-urlencoded": components["schemas"]["FarmerSearchQuery"];
                "multipart/form-data": components["schemas"]["FarmerSearchQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FarmerSearchResult"][];
                };
            };
        };
    };
    v1_monthly_progress_retrieve: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MonthlyProgress"];
                };
            };
        };
    };
    v1_offtakes_list: {
        parameters: {
            query: {
                /** @description The pagination cursor value. */
                cursor?: string;
                /** @description Which field to use when ordering the results. */
                ordering?: string;
                programme: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaginatedOfftakeHistoryRowList"];
                };
            };
        };
    };
    v1_offtake_pricing_retrieve: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OfftakePricingState"];
                };
            };
            /** @description No response body */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    v1_orders_list: {
        parameters: {
            query?: {
                /** @description Number of results to return per page. */
                limit?: number;
                /** @description The initial index from which to return the results. */
                offset?: number;
                /** @description Which field to use when ordering the results. */
                ordering?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaginatedOrderRowList"];
                };
            };
        };
    };
    v1_orders_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderCreate"];
                "application/x-www-form-urlencoded": components["schemas"]["OrderCreate"];
                "multipart/form-data": components["schemas"]["OrderCreate"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderRow"];
                };
            };
        };
    };
    v1_orders_programmes_list: {
        parameters: {
            query?: {
                /** @description Which field to use when ordering the results. */
                ordering?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProgrammeRow"][];
                };
            };
        };
    };
    v1_orders_submissions_list: {
        parameters: {
            query?: {
                /** @description Number of results to return per page. */
                limit?: number;
                /** @description The initial index from which to return the results. */
                offset?: number;
                /** @description Which field to use when ordering the results. */
                ordering?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaginatedSubmissionRowList"];
                };
            };
        };
    };
    v1_orders_submissions_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmissionCreate"];
                "application/x-www-form-urlencoded": components["schemas"]["SubmissionCreate"];
                "multipart/form-data": components["schemas"]["SubmissionCreate"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionRow"];
                };
            };
        };
    };
    v1_orders_submissions_feedback_partial_update: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                submission_id: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["PatchedFeedbackInput"];
                "application/x-www-form-urlencoded": components["schemas"]["PatchedFeedbackInput"];
                "multipart/form-data": components["schemas"]["PatchedFeedbackInput"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubmissionRow"];
                };
            };
        };
    };
    v1_per_diem_list: {
        parameters: {
            query?: {
                /** @description Number of results to return per page. */
                limit?: number;
                /** @description The initial index from which to return the results. */
                offset?: number;
                /** @description Which field to use when ordering the results. */
                ordering?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaginatedPerDiemRowList"];
                };
            };
        };
    };
    v1_reference_retrieve: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReferenceResponse"];
                };
            };
        };
    };
    v1_requisitions_list: {
        parameters: {
            query?: {
                /** @description Number of results to return per page. */
                limit?: number;
                /** @description The initial index from which to return the results. */
                offset?: number;
                /** @description Which field to use when ordering the results. */
                ordering?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PaginatedRequisitionTrackRowList"];
                };
            };
        };
    };
    v1_sync_create: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SyncRequest"];
                "application/x-www-form-urlencoded": components["schemas"]["SyncRequest"];
                "multipart/form-data": components["schemas"]["SyncRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SyncResponse"];
                };
            };
        };
    };
}

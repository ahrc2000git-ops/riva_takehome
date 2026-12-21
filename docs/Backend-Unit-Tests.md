# Backend Test Catalog

This document catalogs the C# xUnit tests in `riva_test/BookingServiceTest`. It includes focused unit tests, HTTP integration tests, repository tests, and concurrency tests. The standalone SQL scripts and their xUnit runner are documented separately in [SQL Unit Tests](SQL-Unit-Tests.md).

## Booking creation and retrieval

Source: `riva_test/BookingServiceTest/BookingsEndpointTests.cs`

- `Create_returns_201_exact_location_and_get_returns_the_same_persisted_booking`: Creates a booking through HTTP, verifies the `201` response and relative `Location`, and confirms that GET returns the persisted booking and slots.
- `Adjacent_same_room_and_identical_windows_in_different_rooms_succeed`: Verifies half-open adjacency in one room and independent identical windows in different rooms.
- `End_at_midnight_persists_only_the_occupied_utc_date`: Ensures an exclusive midnight end does not create an empty slot on the following day.
- `Every_overlap_shape_returns_privacy_safe_conflict_and_no_new_rows`: Tests exact, partial, contained, and wrapping overlaps, including privacy-safe `409` responses and rollback.
- `Multi_day_creation_persists_three_ordered_contiguous_slots_and_allows_adjacent_tail`: Checks UTC day splitting, slot order and continuity, and an adjacent multi-day tail booking.
- `Multi_day_midnight_end_persists_three_slots_while_fifteen_minutes_past_midnight_persists_fourth_slot`: Distinguishes an exact midnight end from a range that genuinely occupies the next day.
- `Conflict_on_any_day_rolls_back_the_entire_multi_day_booking`: Verifies that a conflict on any day prevents the entire parent and all its slots from being persisted.
- `Multi_day_conflict_returns_all_occupied_windows_in_order_and_persists_nothing_new`: Checks complete, ordered conflict-window reporting without booker identity or partial writes.
- `Non_strict_utc_timestamp_syntax_returns_400_problem_details`: Rejects offset-less, non-zero-offset, and `+00:00` timestamps through the real JSON binding pipeline.
- `Off_grid_or_subminute_precision_returns_400_and_no_rows`: Rejects off-grid minutes, seconds, and fractional seconds at either endpoint.
- `Duration_violations_return_400_with_locked_advice`: Verifies the minimum-duration and separate-booking guidance for invalid durations.
- `Past_now_zero_length_and_reversed_ranges_return_400`: Tests past starts, a start exactly at now, empty ranges, and reversed ranges.
- `Empty_or_malformed_request_guids_return_400`: Verifies invalid room and user IDs in request bodies produce RFC 7807 errors without writes.
- `Empty_or_malformed_get_booking_id_returns_400`: Verifies malformed and all-zero GET route IDs return `400 ProblemDetails`.
- `Exact_minimum_and_maximum_durations_are_accepted`: Confirms that exactly 15 minutes and exactly 14 days are valid, including all 14 daily slots.
- `Unknown_room_unknown_user_and_inactive_user_return_404`: Checks missing rooms, missing users, and inactive users without partial booking rows.
- `Unknown_get_booking_id_returns_404`: Verifies a well-formed but unknown booking ID returns `404 ProblemDetails`.
- `Get_maps_parent_and_slot_lifecycle_boundaries_and_cancellation_independently`: Tests Upcoming, InProgress, Past, and Cancelled mapping independently for parents and children.

## Booking and slot cancellation

Source: `riva_test/BookingServiceTest/BookingCancellationEndpointTests.cs`

- `Full_cancellation_uses_one_fake_timestamp_and_preserves_the_complete_audit`: Cancels single- and multi-day parents and all active children using one timestamp while retaining every row.
- `Full_cancellation_preserves_a_previously_cancelled_childs_original_timestamp`: Ensures full cancellation does not overwrite an earlier child-cancellation timestamp.
- `Repeated_full_cancel_and_rebook_cycles_retain_all_generations_and_release_occupancy_immediately`: Performs repeated cancel/rebook cycles and verifies retained history plus one final active generation.
- `Invalid_route_ids_return_400_before_lookup_and_leave_all_persisted_state_unchanged`: Tests invalid parent and slot route IDs on both cancellation endpoints.
- `Unknown_and_mismatched_cancellation_targets_return_404_without_partial_writes`: Covers unknown parents, unknown slots, and slots belonging to another parent.
- `Re_cancelling_a_parent_returns_privacy_safe_409_without_overwriting_audit_timestamps`: Verifies duplicate parent cancellation returns `409`, including precedence over the started-booking cutoff.
- `Re_cancelling_a_slot_returns_privacy_safe_409_without_overwriting_parent_or_child_timestamps`: Verifies duplicate slot cancellation preserves all audit fields.
- `Active_future_slot_beneath_cancelled_parent_returns_409_without_overwriting_audit_timestamps`: Uses direct SQL to create an inconsistent cancelled-parent/active-child state and verifies defensive slot-cancellation rejection.
- `Full_cancellation_rejects_started_exact_start_and_fully_past_parents_without_mutation`: Rejects parent cancellation before, at, and after the allowed start boundary without mutation.
- `In_progress_parent_and_started_slots_reject_but_unstarted_wednesday_cancels_using_its_own_start`: Confirms parent and elapsed-slot cutoffs while allowing an independently unstarted day to be cancelled.
- `Cancelled_wednesday_is_immediately_rebookable_excluded_from_bookings_and_retained_by_unfiltered_get`: Verifies partial-day occupancy release, rebooking, list exclusion, and unfiltered GET audit retention.
- `Exact_start_uses_fresh_active_slot_while_cancelled_slot_precedence_remains_409_at_and_after_start`: Distinguishes exact-start `400` behavior from duplicate-cancelled-slot `409` precedence.
- `Last_slot_cancellation_atomically_rolls_up_parent_and_rollup_timestamp_cannot_be_overwritten`: Tests penultimate, final, and sole-slot cancellation plus immutable parent rollup.
- `Cancelling_last_upcoming_slot_keeps_parent_active_when_only_elapsed_non_cancelled_slots_remain`: Ensures elapsed non-cancelled children still keep a parent active.
- `Cancelling_trailing_slots_then_advancing_time_moves_original_parent_to_past_with_only_elapsed_active_children`: Verifies active-to-past movement based on remaining slot ends rather than the original parent end.
- `Concurrent_distinct_final_slot_cancellations_commit_parent_rollup_without_zero_orphan_or_500`: Races cancellation of different final slots and verifies atomic parent rollup.

## Booking list and lifecycle queries

Source: `riva_test/BookingServiceTest/BookingListEndpointTests.cs`

- `All_rooms_active_bookings_support_day_and_room_filters_with_exact_grouped_contract`: Tests all-room active reads, optional filters, parent grouping, and exact DTO structure.
- `Room_bookings_start_middle_and_end_dates_return_same_parent_with_only_that_day_slot`: Verifies day-scoped reads return the same multi-day parent with only the relevant child.
- `Exclusive_midnight_booking_matches_only_its_occupied_utc_date`: Ensures midnight-exclusive ranges appear only on their occupied UTC date.
- `Exact_now_boundary_partitions_all_active_views_and_past_view`: Tests the exact slot-end boundary across active, room, user, and past views.
- `Mid_span_parent_appears_in_active_and_past_views_with_disjoint_slot_subsets`: Verifies one multi-day parent can contribute different children to active and past responses.
- `User_views_include_only_that_users_slots_across_rooms_and_exclude_other_users`: Tests user scoping across rooms and exclusion of other users' bookings.
- `Past_filters_combine_with_and_semantics_and_return_exact_descending_subsets`: Verifies combinable room, user, and date filters with descending past ordering.
- `Cancellation_exclusion_is_defensive_and_get_by_id_remains_unfiltered`: Checks cancelled-parent and cancelled-child exclusion from lists while GET-by-ID retains all history.
- `Cancelled_trailing_slots_do_not_keep_elapsed_parent_active`: Ensures cancelled future children cannot keep an otherwise elapsed booking active.
- `Active_and_past_ordering_include_parent_id_ties_and_direction_aware_children`: Tests deterministic parent tie-breaking and ascending/descending child ordering.
- `Invalid_dates_return_400_problem_details_on_every_applicable_route`: Exercises malformed, empty, non-contract, and impossible dates on every date-capable route.
- `Invalid_guids_return_400_problem_details_on_every_applicable_route`: Covers malformed, empty, and all-zero route and query GUIDs.
- `Unknown_or_inactive_references_return_404_even_when_combined_filters_guarantee_no_matches`: Verifies reference validation before empty-result responses.
- `Known_empty_room_and_active_user_return_200_empty_array_after_reference_checks`: Confirms valid references with no matching rows return exact empty arrays.
- `Past_validates_all_input_syntax_before_performing_reference_checks`: Tests validation precedence when both syntax and references are invalid.

## Concurrency and race conditions

Source: `riva_test/BookingServiceTest/ConcurrencyTests.cs`

- `Race_1_same_room_overlapping_single_day_posts_have_exactly_one_atomic_winner`: Two overlapping POSTs produce one atomic winner and one privacy-safe conflict.
- `Race_2_multi_day_creation_races_are_atomic`: Races multi-day against multi-day and multi-day against a 15-minute request without partial rows.
- `Race_3_different_rooms_identical_window_both_commit`: Confirms identical windows in unrelated rooms both commit.
- `Race_4_same_room_adjacent_half_open_windows_both_commit`: Confirms adjacent same-room requests both commit at their shared endpoint.
- `Race_5_duplicate_full_cancellations_preserve_the_actual_winners_timestamp`: Races duplicate parent cancellations and preserves the actual winner's audit timestamp.
- `Race_6_duplicate_last_active_slot_cancellations_rollup_once_and_preserve_old_timestamp`: Verifies one parent rollup and preservation of older child history.
- `Race_7_one_hundred_request_single_room_burst_has_one_winner_and_99_conflicts`: Verifies exactly one `201`, 99 `409` responses, and no deadlock under a 100-request burst.
- `Race_8_one_hundred_request_five_room_burst_has_exactly_one_winner_per_room`: Produces one winner in each of five rooms under 100 competing requests.
- `Race_9_staggered_multi_day_chain_burst_commits_only_complete_nonoverlapping_winners`: Checks 25 staggered multi-day requests for complete, non-overlapping winners only.
- `Race_10_full_delete_versus_single_slot_delete_has_only_two_valid_atomic_outcomes`: Races the two cancellation routes and permits only valid serialized outcomes.
- `Race_11_full_cancellation_racing_20_rebooking_posts_leaves_at_most_one_active_booking`: Verifies cancellation audit retention and at most one active replacement.
- `Race_12_25_duplicate_cancellations_with_30_concurrent_reads_are_atomic_and_tear_free`: Combines duplicate DELETEs with read traffic to verify stable snapshots and timestamps.
- `Race_13_twenty_non_overlapping_posts_all_commit`: Confirms 20 independent writes all commit in same-room and different-room variants.

## Validation and UTC time handling

### Booking validation

Source: `riva_test/BookingServiceTest/BookingValidatorTests.cs`

- `Validate_accepts_all_supported_minute_increments`: Accepts `:00`, `:15`, `:30`, and `:45` starts with the exact minimum duration.
- `Validate_rejects_null_request_with_required_message`: Returns the required-body validation error instead of dereferencing null.
- `Validate_rejects_empty_room_and_user_ids`: Checks field-specific errors for empty room and user GUIDs.
- `Validate_rejects_nonzero_offsets_in_direct_requests`: Rejects non-UTC offsets at either timestamp in directly constructed requests.
- `Validate_rejects_off_grid_minutes`: Rejects off-grid start and end minutes independently.
- `Validate_rejects_seconds_and_subsecond_precision`: Rejects seconds, fractional seconds, and individual ticks at either endpoint.
- `Validate_rejects_zero_and_reversed_ranges`: Enforces strictly increasing timestamps before duration checks.
- `Validate_enforces_exact_and_below_minimum_duration`: Accepts exactly 15 minutes and rejects shorter positive ranges.
- `Validate_enforces_exact_and_over_maximum_duration`: Accepts exactly 14 days and rejects the next valid grid interval beyond it.
- `Validate_requires_a_strictly_future_start`: Rejects past and exactly-now starts while accepting a strictly future start.
- `Validate_uses_the_injected_time_provider`: Confirms validation responds to the injected clock rather than the system clock.
- `Validate_applies_rules_in_the_locked_order`: Verifies deterministic error precedence when several rules are violated.

### UTC slot splitting

Source: `riva_test/BookingServiceTest/BookingSlotSplitterTests.cs`

- `Split_returns_one_slot_for_a_same_day_range`: Produces one slot for a range contained within one UTC day.
- `Split_excludes_an_empty_slot_when_end_is_midnight`: Avoids an empty final slot at an exclusive midnight end.
- `Split_creates_two_slots_across_midnight`: Splits a cross-midnight range into two contiguous slots.
- `Split_creates_three_ordered_slots_for_a_multi_day_range`: Produces ordered, contiguous daily slices across several days.
- `Split_supports_exact_fourteen_days_starting_mid_day`: Handles the maximum duration when the first and last days are partial.
- `Split_supports_exact_fourteen_midnight_to_midnight_days`: Produces exactly 14 full-day slots for a midnight-to-midnight maximum booking.

### UTC JSON conversion

Source: `riva_test/BookingServiceTest/UtcZDateTimeOffsetConverterTests.cs`

- `Deserialize_accepts_supported_trailing_Z_syntax`: Accepts supported minute, second, and fractional-second forms with uppercase `Z`.
- `Deserialize_rejects_invalid_tokens_and_values`: Rejects invalid offsets, casing, whitespace, dates, precision, and non-string JSON tokens.
- `Serialize_emits_seconds_and_uppercase_Z_for_whole_seconds`: Emits whole-second timestamps in the required UTC format.
- `Serialize_emits_only_significant_fractional_digits_in_utc`: Normalizes offsets to UTC and trims insignificant fractional zeros.
- `Round_trip_preserves_the_instant_and_all_ticks`: Preserves the exact UTC instant and tick precision through serialization and deserialization.

## JSON and domain contracts

### DTO JSON contracts

Source: `riva_test/BookingServiceTest/DtoJsonContractTests.cs`

- `Booking_response_serializes_the_locked_json_contract`: Verifies exact booking response property names, values, slot structure, and timestamp formats.
- `Booking_status_serializes_as_an_exact_string`: Locks the JSON string for every lifecycle status.
- `Default_booking_response_serializes_slots_as_an_empty_array`: Prevents null slot collections in default responses.
- `Request_room_user_and_conflict_dtos_use_camel_case`: Verifies request, room, user, and conflict DTO naming contracts.
- `Create_booking_request_rejects_plus_zero_offset_json`: Confirms strict trailing-`Z` request deserialization.

### Domain model contracts

Source: `riva_test/BookingServiceTest/DomainContractTests.cs`

- `Domain_models_have_the_required_shape`: Checks the required domain-model properties and types.
- `Dtos_have_the_required_shape`: Checks public DTO property names, types, and mutability contracts.
- `Dto_defaults_are_non_null_and_cancelled_defaults_to_null`: Verifies collection defaults and nullable cancellation fields.
- `Conflict_window_contains_only_start_and_end`: Ensures conflict windows expose timestamps without booker identity.

## Reference data, pagination, and repository behavior

### Rooms HTTP API

Source: `riva_test/BookingServiceTest/RoomsEndpointTests.cs`

- `Default_request_returns_exact_first_page_envelope_and_ordered_rooms`: Verifies default pagination, totals, ordering, and exact room DTOs.
- `Remaining_and_beyond_end_pages_preserve_requested_page_and_totals`: Tests later pages and beyond-end empty pages without clamping.
- `Custom_valid_page_sizes_calculate_parameterized_pages_and_metadata`: Covers independent defaults, custom sizes, maximum size, and total-page calculation.
- `Very_large_valid_page_uses_overflow_safe_offset_without_clamping`: Ensures large page numbers cannot wrap onto an earlier page.
- `Invalid_numeric_pagination_returns_bad_request_problem_details`: Rejects zero, negative, and over-maximum numeric pagination values.
- `Non_integer_pagination_returns_model_binding_problem_details`: Verifies model-binding failures use the RFC 7807 response contract.

### Users HTTP API

Source: `riva_test/BookingServiceTest/UsersEndpointTests.cs`

- `Users_returns_exact_ordered_active_seed_contract`: Returns the exact active seeded users in deterministic name order.
- `Committed_inactive_user_is_excluded_without_changing_active_count`: Ensures inactive users remain excluded and are not reactivated by initialization.

### Room service

Source: `riva_test/BookingServiceTest/RoomServiceTests.cs`

- `GetRoomsAsync_returns_zero_total_pages_when_no_rooms_exist`: Verifies an empty repository produces zero total pages rather than a divide-by-zero or false page.

### Reference repositories

Source: `riva_test/BookingServiceTest/ReferenceRepositoryTests.cs`

- `RoomExistsAsync_returns_true_for_existing_and_false_for_unknown_room`: Distinguishes existing, unknown, and empty room IDs.
- `GetActiveUserAsync_returns_active_user_and_null_for_missing_or_inactive_user`: Returns active user data and null for missing or inactive rows.

### Booking repository reference failures

Source: `riva_test/BookingServiceTest/BookingRepositoryForeignKeyTests.cs`

- `CreateBookingAsync_with_missing_reference_throws_not_found_and_writes_nothing`: Translates missing room/user references into domain not-found errors without partial rows.

## Error handling, CORS, and API exposure

### Global exception handling

Source: `riva_test/BookingServiceTest/GlobalExceptionHandlerTests.cs`

- `Validation_exception_maps_to_400_problem_details`: Maps domain validation failures to sanitized `400 ProblemDetails`.
- `Not_found_exception_maps_to_404_problem_details`: Maps domain not-found failures to sanitized `404 ProblemDetails`.
- `Conflict_exception_maps_to_409_with_ordered_identity_free_windows`: Verifies ordered conflict windows, trailing-`Z` timestamps, and identity-free payloads.
- `Single_conflict_is_still_an_array`: Prevents a one-window conflict collection from collapsing into an object.
- `Unrelated_exception_is_not_claimed`: Leaves unexpected exceptions to ASP.NET Core's outer exception pipeline.
- `Conflict_exception_materializes_windows_and_exposes_no_identity`: Snapshots and orders conflict input while preventing identity-bearing properties.

### CORS

Source: `riva_test/BookingServiceTest/CorsTests.cs`

- `Allowed_angular_origin_receives_successful_cors_preflight`: Verifies the configured Angular development origin receives a successful preflight.
- `Untrusted_origin_receives_no_allow_origin_header`: Ensures an untrusted origin is not granted an allow-origin header.
- `Blank_cors_origins_configuration_falls_back_to_default_angular_origin`: Tests whitespace configuration fallback.
- `Custom_cors_origin_override_replaces_default_origin`: Verifies custom origins replace, rather than extend, the default origin.

### Swagger

Source: `riva_test/BookingServiceTest/SwaggerSmokeTests.cs`

- `Swagger_json_endpoint_returns_200_ok`: Confirms the Development Swagger JSON endpoint is available.

## Database initialization, startup resilience, and test infrastructure

### Database initialization

Source: `riva_test/BookingServiceTest/DatabaseInitializerTests.cs`

- `InitializeAsync_twice_is_non_destructive_and_preserves_exact_seed_data`: Verifies repeated initialization preserves the exact seeded rooms and users.
- `InitializeAsync_creates_a_supporting_index_for_every_foreign_key`: Ensures every foreign key has a supporting leading-column index.

### Startup retry

Source: `riva_test/BookingServiceTest/DatabaseStartupRetryTests.cs`

- `RunAsync_retries_transient_failures_until_success`: Retries transient PostgreSQL failures until the startup action succeeds.
- `RunAsync_does_not_retry_non_transient_failures`: Rethrows non-transient failures immediately.
- `RunAsync_rethrows_after_max_attempts_are_exhausted`: Stops after the configured attempt limit and preserves the final failure.
- `RunAsync_stops_retrying_when_cancelled`: Honors cancellation while waiting or retrying.

### Integration-test factory

Source: `riva_test/BookingServiceTest/BookingApiFactoryTests.cs`

- `Factory_uses_fixture_database_and_same_fake_clock_across_clients`: Verifies the shared database and injected fake clock are used consistently.
- `Disposing_factory_does_not_dispose_shared_postgres_data_source`: Ensures factory disposal leaves the collection-owned data source usable.

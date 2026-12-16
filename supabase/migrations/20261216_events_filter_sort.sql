-- Using the filter and sort menus in the list of pieces.
alter table public.analytics_events drop constraint analytics_events_name_check;
alter table public.analytics_events add constraint analytics_events_name_check check (name = any (array[
  'visit', 'photo_added', 'tidy_preview', 'tidy_kept', 'measured', 'piece_added', 'details_opened', 'shop_clicked',
  'picture_saved', 'consult_opened', 'consult_sent', 'room_reopened', 'sample_room', 'drawing_view', 'ar_open',
  'tidy_up', 'room_ready', 'frame_chosen', 'filter_used', 'sort_used'
]));

-- CI disposable database only: represent one legacy campaign and review.
insert into public.campaigns(id,name,warehouse,zone) values('period-legacy','Fixture historical','H','Z');
insert into public.campaign_locations(id,campaign_id,warehouse,zone,location,location_key)
 values('period-legacy-l','period-legacy','H','Z','L','period-legacy-key');
insert into public.review_batches(id,name) values('period-legacy-r','Fixture historical review');

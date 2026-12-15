-- product_key() folds accents as foldKey() in _shared/logic/text.ts does: every
-- Latin letter with a mark (Latin-1, Extended-A/B, Extended Additional), and
-- marks typed as separate combining characters ("cafe" + U+0301). Before, only a
-- short list was folded and any other accented letter became a space
-- ("Şakşuka" was "ak uka" here, "saksuka" in the app). The table below is
-- foldKey's own answer for each of those letters; tests/fixtures/fold_keys.json
-- holds names both sides check (fold_keys_test.sql, logic/tests/text.test.ts).

create or replace function public.product_key(p text)
returns text
language sql immutable parallel safe set search_path = ''
as $$
  select trim(regexp_replace(regexp_replace(translate(
    replace(replace(replace(replace(lower(coalesce(p, '')), 'œ', 'oe'), 'æ', 'ae'), 'Œ', 'oe'), 'Æ', 'ae'),
    'ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžƠơƯưǍǎǏǐǑǒǓǔǕǖǗǘǙǚǛǜǞǟǠǡǦǧǨǩǪǫǬǭǰǴǵǸǹǺǻȀȁȂȃȄȅȆȇȈȉȊȋȌȍȎȏȐȑȒȓȔȕȖȗȘșȚțȞȟȦȧȨȩȪȫȬȭȮȯȰȱȲȳḀḁḂḃḄḅḆḇḈḉḊḋḌḍḎḏḐḑḒḓḔḕḖḗḘḙḚḛḜḝḞḟḠḡḢḣḤḥḦḧḨḩḪḫḬḭḮḯḰḱḲḳḴḵḶḷḸḹḺḻḼḽḾḿṀṁṂṃṄṅṆṇṈṉṊṋṌṍṎṏṐṑṒṓṔṕṖṗṘṙṚṛṜṝṞṟṠṡṢṣṤṥṦṧṨṩṪṫṬṭṮṯṰṱṲṳṴṵṶṷṸṹṺṻṼṽṾṿẀẁẂẃẄẅẆẇẈẉẊẋẌẍẎẏẐẑẒẓẔẕẖẗẘẙẠạẢảẤấẦầẨẩẪẫẬậẮắẰằẲẳẴẵẶặẸẹẺẻẼẽẾếỀềỂểỄễỆệỈỉỊịỌọỎỏỐốỒồỔổỖỗỘộỚớỜờỞởỠỡỢợỤụỦủỨứỪừỬửỮữỰựỲỳỴỵỶỷỸỹ',
    'aaaaaaceeeeiiiinooooouuuuyaaaaaaceeeeiiiinooooouuuuyyaaaaaaccccccccddeeeeeeeeeegggggggghhiiiiiiiiijjkkllllllnnnnnnoooooorrrrrrssssssssttttuuuuuuuuuuuuwwyyyzzzzzzoouuaaiioouuuuuuuuuuaaaaggkkoooojggnnaaaaaaeeeeiiiioooorrrruuuusstthhaaeeooooooooyyaabbbbbbccddddddddddeeeeeeeeeeffgghhhhhhhhhhiiiikkkkkkllllllllmmmmmmnnnnnnnnoooooooopppprrrrrrrrssssssssssttttttttuuuuuuuuuuvvvvwwwwwwwwwwxxxxyyzzzzzzhtwyaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeiiiioooooooooooooooooooooooouuuuuuuuuuuuuuyyyyyyyy'),
    '[\u0300-\u036f]', '', 'g'),
    '[^a-z0-9]+', ' ', 'g'))
$$;

-- Two products of one household (or two shared ones) that the new fold makes
-- the same name: stop here and say which, rather than break the unique index.
do $$
declare v_clash text;
begin
  select string_agg(names, '; ') into v_clash from (
    select string_agg(name_fr, ' = ') as names
    from public.products
    group by household_id, public.product_key(name_fr)
    having count(*) > 1
  ) x;
  if v_clash is not null then
    raise exception 'product_key: these products would share a name: %', v_clash;
  end if;
end $$;

-- The stored keys (generated columns) are worked out again on update.
update public.products set name_fr = name_fr
where search_key is distinct from public.product_key(name_fr)
   or match_keys is distinct from public.product_keys(array[name_fr, name_en] || aliases);

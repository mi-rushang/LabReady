// SPDX-FileCopyrightText: 2026 Rushang Hajare
// SPDX-License-Identifier: Apache-2.0

import sdk from "./vendor/posthog.js";
import {safeFields} from "./analytics-schema.js";
let initialized=false;
addEventListener("message",({origin,source,data})=>{
  if(parent===window || source!==parent || origin!==location.origin || !data) return;
  if(!initialized && data.type==="init"){
    const {key,host,device}=data;
    if(!/^phc_[A-Za-z0-9]+$/.test(key) || !["https://us.i.posthog.com","https://eu.i.posthog.com"].includes(host)) return;
    const distinct=crypto.randomUUID();
    sdk.init(key,{
      api_host:host, persistence:"memory",disable_persistence:true,bootstrap:{distinctID:distinct},
      autocapture:false,capture_pageview:false,capture_pageleave:false,capture_exceptions:false,
      disable_session_recording:true,disable_surveys:true,capture_performance:false,person_profiles:"never",
      advanced_disable_flags:true,advanced_disable_feature_flags:true,disable_external_dependency_loading:true,
      save_campaign_params:false,save_referrer:false,ip:false,request_batching:false,disable_compression:true,
      __preview_disable_xhr_credentials:true,
      before_send(payload) {
        const props=payload && safeFields(payload.event,payload.properties);
        if(!props) return null;
        return {event:payload.event,uuid:payload.uuid,timestamp:payload.timestamp,
          properties:{...props,token:key,distinct_id:distinct,$process_person_profile:false,$geoip_disable:true,
            environment:"production",sample_document:false,app_version:"2.1",device_category:device==="mobile"?"mobile":"desktop"}};
      }
    });
    initialized=true;
    parent.postMessage({type:"metrics-ready"},origin);
  } else if(initialized && data.type==="event"){
    const fields=safeFields(data.event,data.fields);
    if(fields) sdk.capture(data.event,fields);
  }
});
